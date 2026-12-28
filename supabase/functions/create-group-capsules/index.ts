import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireCronSecret } from '../_shared/cronAuth.ts';
import { drain, respondThenRun } from '../_shared/cronRun.ts';
import { pushToUsers } from '../_shared/expoPush.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

type Reminder = {
  group_id: string;
  name: string;
  members: { user_id: string; token: string | null }[];
};

// Which groups are due, and their Alerts rows, are decided in claim_group_reminders.
async function processReminders(counts: { reminded: number }) {
  await drain(Date.now() + 20_000, async () => {
    const { data, error } = await supabase.rpc('claim_group_reminders');
    if (error) {
      console.error('claim_group_reminders failed:', error.message);
      return 0;
    }
    const groups = data as Reminder[];
    const recipients = groups.flatMap((g) =>
      g.members.filter((m) => m.token).map((m) => ({
        userId: m.user_id,
        message: {
          to: m.token!,
          title: '⏳ Group capsule opening soon',
          body: `${g.name} opens soon. Add your photos before it does.`,
          data: { groupId: g.group_id },
          sound: 'default' as const,
        },
      }))
    );
    await pushToUsers(supabase, recipients);
    counts.reminded += recipients.length;
    return groups.length;
  });
}

Deno.serve(async (req: Request) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  return respondThenRun(async () => {
    const counts = { reminded: 0 };
    const now = new Date().toISOString();

    // Isolated so a failure here can never block the capsule-creation path
    // below (matches unlock-capsules' dispatchReminders try/catch — "reminders
    // are best-effort").
    try {
      await processReminders(counts);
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
      throw new Error(error.message);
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

    return { processed: groups.length, ...counts };
  });
});
