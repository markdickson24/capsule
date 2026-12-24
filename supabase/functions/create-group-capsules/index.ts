import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireCronSecret } from '../_shared/cronAuth.ts';
import { chunk, readAllPages } from '../_shared/paging.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

// GROUPS.md #4 — Expo rejects a request carrying >100 messages and drops the
// WHOLE batch, so a 100+ member group would silently get zero pushes. Slice
// into ≤100-message requests, posted sequentially (matches unlock-capsules /
// send-superlative-pushes' sendExpoPush).
async function sendExpoPush(messages: object[]) {
  for (let i = 0; i < messages.length; i += 100) {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages.slice(i, i + 100)),
    });
  }
}

async function sendGroupReminder(groupId: string, groupName: string) {
  const { rows: members, error } = await readAllPages<any, { message: string }>((from, to) =>
    supabase
      .from('group_members')
      .select('user_id, users(push_token)')
      .eq('group_id', groupId)
      .order('user_id')
      .range(from, to)
  );
  if (error) console.error(`reminder member read failed for group ${groupId}:`, error.message);
  if (members.length === 0) return;

  const nowIso = new Date().toISOString();
  const notifRows = members.map((m: any) => ({
    user_id: m.user_id,
    group_id: groupId,
    type: 'group_capsule_upcoming',
    sent_at: nowIso,
    pushed_at: nowIso,
  }));
  for (const rows of chunk(notifRows, 500)) {
    const { error: insertErr } = await supabase.from('notifications').insert(rows);
    if (insertErr) console.error(`reminder notification insert failed for group ${groupId}:`, insertErr.message);
  }

  const tokens: string[] = members.map((m: any) => m.users?.push_token).filter(Boolean);
  const messages = tokens.filter((t: string) => t.startsWith('ExponentPushToken[')).map((to: string) => ({
    to,
    title: groupName,
    body: 'Opens soon. Add your photos before it does.',
    data: { groupId },
    sound: 'default' as const,
  }));
  if (messages.length > 0) await sendExpoPush(messages);
}

// Fetches candidates broadly (not paused, reminder configured, due date set,
// not already reminded this cycle) then filters + claims per-row, since the
// per-row "next_capsule_at <= now + reminder_lead_hours" comparison can't be
// expressed as a single PostgREST filter (reminder_lead_hours varies per row).
async function processReminders() {
  const now = new Date();
  const nowIso = now.toISOString();

  const { data: candidates, error } = await supabase
    .from('groups')
    .select('id, name, next_capsule_at, reminder_lead_hours')
    .is('recurrence_paused_at', null)
    .not('reminder_lead_hours', 'is', null)
    .not('next_capsule_at', 'is', null)
    .gt('next_capsule_at', nowIso)
    .is('next_reminder_sent_at', null);

  if (error) {
    console.error('reminder candidates fetch failed:', error.message);
    return;
  }

  for (const group of candidates ?? []) {
    const leadMs = group.reminder_lead_hours * 3_600_000;
    const dueAt = new Date(group.next_capsule_at).getTime() - leadMs;
    if (now.getTime() < dueAt) continue; // not within this group's lead window yet

    // A dorm-sized group gets no early reminder, only the hour-before one from
    // unlock-capsules. It is still stamped so it isn't retried every minute.
    // Checked before the claim so a failed check retries on the next tick.
    const { data: isLarge, error: largeErr } = await supabase.rpc('group_is_large', { p_group_id: group.id });
    if (largeErr) {
      console.error(`group_is_large failed for group ${group.id}:`, largeErr.message);
      continue;
    }

    // Claim atomically — an overlapping tick's claim matches zero rows here.
    const { data: claimedRows, error: claimErr } = await supabase
      .from('groups')
      .update({ next_reminder_sent_at: nowIso })
      .eq('id', group.id)
      .is('next_reminder_sent_at', null)
      .select('id');
    if (claimErr) {
      console.error(`reminder claim failed for group ${group.id}:`, claimErr.message);
      continue;
    }
    if (!claimedRows || claimedRows.length === 0) continue;

    if (!isLarge) await sendGroupReminder(group.id, group.name);
  }
}

Deno.serve(async (req: Request) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  const now = new Date().toISOString();

  // Isolated so a failure here can never block the capsule-creation path
  // below (matches unlock-capsules' dispatchReminders try/catch — "reminders
  // are best-effort").
  try {
    await processReminders();
  } catch (_e) {
    // swallow — reminders are best-effort
  }

  const { data: dueGroups, error } = await supabase
    .from('groups')
    .select('id')
    .neq('recurrence_interval', 'manual')
    .is('recurrence_paused_at', null)
    .lte('next_capsule_at', now);

  if (error) {
    console.error('fetch due groups failed:', error.message);
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }

  const groups = dueGroups ?? [];
  console.log(`create-group-capsules: ${groups.length} group(s) due`);

  for (const group of groups) {
    // run_group_cycle does the whole cycle in one transaction: claim, capsule,
    // members, awards. Isolated per group so one bad row only loses its own.
    try {
      const { error: cycleErr } = await supabase.rpc('run_group_cycle', { p_group_id: group.id });
      if (cycleErr) console.error(`run_group_cycle failed for group ${group.id}:`, cycleErr.message);
    } catch (e) {
      console.error(`run_group_cycle threw for group ${group.id}:`, e instanceof Error ? e.message : e);
    }
  }

  return new Response(JSON.stringify({ processed: groups.length }), {
    headers: { 'Content-Type': 'application/json' },
  });
});
