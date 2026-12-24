import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireCronSecret } from '../_shared/cronAuth.ts';
import { openedPush } from '../_shared/groupOpenText.ts';
import { chunk, readAllPages } from '../_shared/paging.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

let lastCallTime = 0;
const RATE_LIMIT_MS = 55_000;

type ExpoMessage = {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  sound: 'default';
};

// Phrase the time-to-unlock from the actual remaining ms, so the copy is correct
// regardless of exactly which minute the reminder fired.
function formatRemaining(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min >= 20 * 60) return 'tomorrow';
  if (min >= 90) return `in about ${Math.round(min / 60)} hours`;
  if (min >= 45) return 'in about an hour';
  if (min >= 2) return `in ${min} minutes`;
  return 'in moments';
}

// Expo's push API rejects a request carrying more than 100 messages — beyond
// that the WHOLE batch fails, which for a 100+ member capsule unlocking would
// silently drop every push for that tick. Slice into ≤100-message requests
// (sequential, to stay friendly with Expo's rate limits).
async function sendExpoPush(messages: ExpoMessage[]): Promise<void> {
  for (let i = 0; i < messages.length; i += 100) {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages.slice(i, i + 100)),
    });
  }
}

// PERFORMANCE.md #10 residual: one members query per batch of capsules
// (.in) instead of one query per capsule — a tick that unlocks or reminds
// N capsules used to make N round-trips here.
type MemberPush = { tokens: string[]; userIds: string[] };
const EMPTY_MEMBER_PUSH: MemberPush = { tokens: [], userIds: [] };

async function pushTokensForMany(capsuleIds: string[]): Promise<Map<string, MemberPush>> {
  const byCapsule = new Map<string, MemberPush>();
  if (capsuleIds.length === 0) return byCapsule;

  // Ids go in the URL, so they are chunked; each chunk is read to the end.
  const members: any[] = [];
  for (const ids of chunk(capsuleIds, 100)) {
    const { rows, error } = await readAllPages<any, { message: string }>((from, to) =>
      supabase
        .from('capsule_members')
        .select('capsule_id, user_id, users(push_token)')
        .in('capsule_id', ids)
        .not('joined_at', 'is', null)
        .order('capsule_id')
        .order('user_id')
        .range(from, to)
    );
    if (error) console.error(`member read failed for capsules ${ids.join(', ')}:`, error.message);
    members.push(...rows);
  }

  for (const m of members) {
    let entry = byCapsule.get(m.capsule_id);
    if (!entry) {
      entry = { tokens: [], userIds: [] };
      byCapsule.set(m.capsule_id, entry);
    }
    if (m.user_id) entry.userIds.push(m.user_id);
    const token = m.users?.push_token;
    if (token) entry.tokens.push(token);
  }
  return byCapsule;
}

// Reminder tiers, in firing order. `ms` is how far before unlock_at the tier covers.
const REMINDER_TIERS: { col: string; ms: number }[] = [
  { col: 'unlock_reminder_1d_sent_at', ms: 24 * 60 * 60 * 1000 },
  { col: 'unlock_reminder_1h_sent_at', ms: 60 * 60 * 1000 },
  { col: 'unlock_reminder_10m_sent_at', ms: 10 * 60 * 1000 },
];

async function dispatchReminders(messages: ExpoMessage[]): Promise<number> {
  let reminded = 0;
  // The tier windows OVERLAP (each is `unlock_at <= now() + tier.ms`), and each
  // tier stamps a different column. So a capsule created shortly before unlock
  // is claimed by ALL three tiers in the same tick — which, without this guard,
  // sent every member three near-identical reminders at once. Dedupe per capsule
  // across tiers so each gets at most ONE reminder per run. All tier stamps still
  // commit (so no tier re-fires), and a normal-lead capsule still gets its
  // separate 1d/1h/10m reminders on different ticks — only the simultaneous-claim
  // case collapses. The copy is derived from the real remaining time
  // (formatRemaining), so which tier wins doesn't matter. Mirrors the
  // contribution-nudges dedup (see that function).
  const remindedThisRun = new Set<string>();
  for (const tier of REMINDER_TIERS) {
    const nowIso = new Date().toISOString();
    const cutoff = new Date(Date.now() + tier.ms).toISOString();

    // Atomically stamp + return the capsules that just entered this tier's window.
    // `.is(col, null)` makes it idempotent: only unstamped rows are claimed, so a
    // tier can never double-send even if two ticks overlap.
    const { data: due, error } = await supabase
      .from('capsules')
      .update({ [tier.col]: nowIso })
      .eq('status', 'active')
      .eq('unlock_mode', 'time')
      .is(tier.col, null)
      .gt('unlock_at', nowIso)
      .lte('unlock_at', cutoff)
      .select('id, title, unlock_at');

    if (error || !due?.length) continue;

    const memberMap = await pushTokensForMany(due.map((c) => c.id));
    for (const capsule of due) {
      // Skip a capsule already reminded this run by an earlier (wider) tier —
      // the overlapping-window dedup described above.
      if (remindedThisRun.has(capsule.id)) continue;
      remindedThisRun.add(capsule.id);

      const remaining = new Date(capsule.unlock_at).getTime() - Date.now();
      const phrase = formatRemaining(remaining);
      const { tokens, userIds } = memberMap.get(capsule.id) ?? EMPTY_MEMBER_PUSH;

      // Durable in-app rows (pushed_at set — we push inline below). The tier
      // stamp already committed, so a failed insert is unrecoverable — at
      // least make it visible in the function logs instead of silent.
      for (const uids of chunk(userIds, 500)) {
        const { error: reminderInsertError } = await supabase.from('notifications').insert(
          uids.map((uid) => ({
            user_id: uid,
            capsule_id: capsule.id,
            type: 'unlock_reminder',
            pushed_at: nowIso,
          }))
        );
        if (reminderInsertError) {
          console.error(`Failed to insert unlock_reminder rows for capsule ${capsule.id}:`, reminderInsertError);
        }
      }

      for (const token of tokens) {
        messages.push({
          to: token,
          title: '⏳ Capsule unlocking soon',
          body: `"${capsule.title}" unlocks ${phrase}.`,
          data: { capsuleId: capsule.id },
          sound: 'default',
        });
      }
      reminded += tokens.length;
    }
  }
  return reminded;
}

Deno.serve(async (req) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  const now = Date.now();
  if (now - lastCallTime < RATE_LIMIT_MS) {
    return new Response(JSON.stringify({ error: 'Rate limited' }), { status: 429 });
  }
  lastCallTime = now;

  const messages: ExpoMessage[] = [];

  // 1a) Unlock any capsules whose time has come. This still matters for every
  //     capsule nobody happens to have open — claim_capsule_unlock only covers
  //     the ones with a member actually watching.
  const { error } = await supabase
    .from('capsules')
    .update({ status: 'unlocked' })
    .eq('status', 'active')
    .eq('unlock_mode', 'time')
    .lte('unlock_at', new Date().toISOString())
    .select('id');

  if (error) {
    return new Response(JSON.stringify({ error: 'Internal error' }), { status: 500 });
  }

  // 1b) Notify for every unlocked capsule that hasn't been notified YET,
  //     regardless of which path flipped it.
  //
  //     This used to read the rows returned by the update above — which broke
  //     the moment a client could win that race: the update matches zero rows,
  //     and every member who wasn't looking at the screen (i.e. the entire
  //     audience for this push) silently got nothing. The claim-and-stamp on
  //     unlock_notified_at is race-safe against both a concurrent cron tick and
  //     a client flip, so the push fires exactly once either way.
  //
  //     Scoped to unlock_mode='time' to match exactly who received a push
  //     before. proximity/'both' capsules unlock via check_in(), which inserts
  //     no notifications at all — so those members are told nothing today.
  //     That's a real gap, but fixing it is a separate decision, not something
  //     to slip in under a latency change.
  const { data: unlocked, error: claimError } = await supabase
    .from('capsules')
    .update({ unlock_notified_at: new Date().toISOString() })
    .eq('status', 'unlocked')
    .eq('unlock_mode', 'time')
    .is('unlock_notified_at', null)
    .select('id, title, from_schedule, groups(name)');

  if (claimError) {
    console.error('Failed to claim unlock notifications:', claimError);
  }

  const unlockedMemberMap = await pushTokensForMany((unlocked ?? []).map((c) => c.id));
  for (const capsule of unlocked ?? []) {
    const { tokens, userIds } = unlockedMemberMap.get(capsule.id) ?? EMPTY_MEMBER_PUSH;
    const nowIso = new Date().toISOString();

    // Durable in-app rows FIRST, to every joined member (not just those with a
    // push token) — this is the fallback if the push below fails or the member
    // never granted notification permission.
    for (const uids of chunk(userIds, 500)) {
      const { error: notifyError } = await supabase.from('notifications').insert(
        uids.map((uid) => ({
          user_id: uid,
          capsule_id: capsule.id,
          type: 'unlock',
          pushed_at: nowIso,
        }))
      );
      if (notifyError) {
        console.error(`Failed to insert unlock notifications for capsule ${capsule.id}:`, notifyError);
      }
    }

    const push = openedPush(capsule, capsule.from_schedule ? (capsule as any).groups?.name ?? null : null);
    for (const token of tokens) {
      messages.push({
        to: token,
        ...push,
        data: { capsuleId: capsule.id },
        sound: 'default',
      });
    }
  }

  // 2) Countdown reminders (1d / 1h / 10m before unlock). Isolated so a failure
  //    here can never block the unlock path above.
  let reminded = 0;
  try {
    reminded = await dispatchReminders(messages);
  } catch (_e) {
    // swallow — reminders are best-effort
  }

  if (messages.length) {
    // The durable notification rows above are already written — a push failure
    // here (transient Expo/network error) must not fail the whole invocation or
    // block subsequent ticks; the in-app Alerts card is the fallback.
    try {
      await sendExpoPush(messages);
    } catch (e) {
      console.error('sendExpoPush failed:', e);
    }
  }

  return new Response(
    JSON.stringify({ unlocked: unlocked?.length ?? 0, reminded, notified: messages.length })
  );
});
