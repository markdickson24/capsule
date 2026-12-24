import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireCronSecret } from '../_shared/cronAuth.ts';
import { chunk } from '../_shared/paging.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

const TIERS = ['7d', '3d', '1d'] as const;
// A claim takes at most 500 rows, so each tier is claimed until it is empty.
// The cap only stops a bug from spinning forever.
const MAX_ROUNDS = 40;

type ExpoMessage = {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  sound: 'default';
};

async function sendExpoPush(messages: ExpoMessage[]): Promise<void> {
  for (let i = 0; i < messages.length; i += 100) {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages.slice(i, i + 100)),
    });
  }
}

// Phrase the deadline from the actual remaining ms, so the copy is correct
// regardless of exactly which minute the tier fired (mirrors unlock-capsules'
// formatRemaining).
function formatDeadline(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  const days = Math.round(ms / (24 * 60 * 60 * 1000));
  if (days <= 1) return 'tomorrow';
  return `in ${days} days`;
}

Deno.serve(async (req) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  const messages: ExpoMessage[] = [];
  let reminded = 0;

  // The three tier windows OVERLAP (each is `deadline <= now() + Xd`), and each
  // tier stamps a different `_sent_at` column. So a capsule first evaluated
  // already within 1 day of its deadline is claimed by ALL three tiers in the
  // same tick — which, without this guard, sent the same member three identical
  // nudges at once (verified in prod: 3 duplicate contribution_nudge rows for
  // one user+capsule within ~0.5s). Dedupe per (user, capsule) across tiers so
  // each member gets at most ONE nudge per run. All tier stamps still commit
  // (so those tiers never re-fire), and a long-lead capsule still gets its
  // spread-out 7d/3d/1d nudges on separate ticks — only the simultaneous-claim
  // case collapses. The copy is identical across tiers anyway (formatDeadline
  // reads the real remaining time), so which tier wins doesn't matter.
  const nudgedThisRun = new Set<string>();

  const topByCapsule = new Map<string, any[] | null>();

  for (const tier of TIERS) {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const { data: claimed, error } = await supabase.rpc('claim_contribution_nudge_tier', { p_tier: tier });
      if (error) console.error(`claim_contribution_nudge_tier ${tier} failed:`, error);
      if (error || !claimed?.length) break;

      // Group claimed members by capsule so top_contributors is fetched once
      // per capsule, not once per member.
      const byCapsule = new Map<string, { capsuleTitle: string; effectiveDeadline: string; userIds: string[] }>();
      for (const row of claimed as any[]) {
        const entry = byCapsule.get(row.capsule_id) ?? {
          capsuleTitle: row.capsule_title,
          effectiveDeadline: row.effective_deadline,
          userIds: [],
        };
        entry.userIds.push(row.user_id);
        byCapsule.set(row.capsule_id, entry);
      }

      for (const [capsuleId, entry] of byCapsule) {
        // Skip members already nudged this run by an earlier (wider) tier for the
        // same capsule — the overlapping-window dedup described above.
        const userIds = entry.userIds.filter((id) => !nudgedThisRun.has(`${id}:${capsuleId}`));
        if (userIds.length === 0) continue;

        if (!topByCapsule.has(capsuleId)) {
          const { data, error: topError } = await supabase.rpc('top_contributors', { p_capsule_id: capsuleId });
          if (topError) console.error(`top_contributors failed for capsule ${capsuleId}, skipping its nudges:`, topError);
          topByCapsule.set(capsuleId, topError ? null : data ?? []);
        }
        const topContributors = topByCapsule.get(capsuleId);
        if (!topContributors) {
          // Falling through would send the "nobody's added photos yet" copy
          // even when people have — a failed query must not masquerade as a
          // real zero-contributor state. Skip this capsule's batch (the tier
          // stamp already committed; losing the nudge beats lying in it).
          continue;
        }
        const deadlinePhrase = formatDeadline(entry.effectiveDeadline);

        // Ids go in the URL, so both reads are chunked.
        const pushTokenById = new Map<string, string>();
        // Never compare a recipient against a top contributor they've blocked.
        const blockedByRecipient = new Map<string, Set<string>>();
        let blockedError: unknown = null;
        for (const ids of chunk(userIds, 100)) {
          const { data: userRows, error: userError } = await supabase
            .from('users')
            .select('id, push_token')
            .in('id', ids);
          if (userError) console.error(`push token read failed for capsule ${capsuleId}:`, userError);
          for (const u of (userRows ?? []) as any[]) pushTokenById.set(u.id, u.push_token);

          const { data: blockedByRows, error: blockError } = await supabase
            .from('blocked_users')
            .select('blocker_id, blocked_id')
            .in('blocker_id', ids);
          if (blockError) blockedError = blockError;
          for (const b of (blockedByRows ?? []) as any[]) {
            if (!blockedByRecipient.has(b.blocker_id)) blockedByRecipient.set(b.blocker_id, new Set());
            blockedByRecipient.get(b.blocker_id)!.add(b.blocked_id);
          }
        }
        if (blockedError) {
          console.error(`blocked_users read failed for capsule ${capsuleId}, skipping its nudges:`, blockedError);
          continue;
        }

        const rows: any[] = [];
        for (const userId of userIds) {
          nudgedThisRun.add(`${userId}:${capsuleId}`);

          const blockedIds = blockedByRecipient.get(userId) ?? new Set<string>();
          const top = (topContributors ?? []).find((c: any) => !blockedIds.has(c.user_id));

          let title: string;
          let body: string;
          if (top) {
            const topPhotoWord = top.photo_count === 1 ? 'photo' : 'photos';
            title = "⏰ Don't be left out";
            body = `${top.display_name} added ${top.photo_count} ${topPhotoWord} to "${entry.capsuleTitle}" — you haven't added any yet. Locks ${deadlinePhrase}.`;
          } else {
            title = '⏰ Add your photos';
            body = `Nobody's added photos to "${entry.capsuleTitle}" yet — don't be the one holding it up! Locks ${deadlinePhrase}.`;
          }

          rows.push({
            user_id: userId,
            capsule_id: capsuleId,
            actor_id: top?.user_id ?? null,
            type: 'contribution_nudge',
            count: top?.photo_count ?? null,
            pushed_at: new Date().toISOString(),
          });

          const token = pushTokenById.get(userId);
          if (token) {
            messages.push({ to: token, title, body, data: { capsuleId }, sound: 'default' });
          }
        }
        // Tier stamps already committed — a failed insert is unrecoverable;
        // log it instead of silently losing the Alerts rows.
        const { error: insertError } = await supabase.from('notifications').insert(rows);
        if (insertError) {
          console.error(`Failed to insert contribution_nudge rows for capsule ${capsuleId}:`, insertError);
        } else {
          reminded += rows.length;
        }
      }
    }
  }

  if (messages.length) {
    await sendExpoPush(messages);
  }

  return new Response(JSON.stringify({ reminded }));
});
