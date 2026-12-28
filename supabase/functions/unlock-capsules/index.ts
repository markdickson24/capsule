import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireCronSecret } from '../_shared/cronAuth.ts';
import { drain, respondThenRun, RUN_BUDGET_MS } from '../_shared/cronRun.ts';
import { pushToUsers, type PushMessage } from '../_shared/expoPush.ts';
import { openedPush } from '../_shared/groupOpenText.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

type Capsule = {
  id: string;
  title: string;
  unlock_at: string;
  from_schedule: boolean;
  group_name: string | null;
  members: { user_id: string; token: string | null }[];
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

/** A claim RPC's batch, or nothing (logged) when it failed. */
async function claim(name: string): Promise<Capsule[]> {
  const { data, error } = await supabase.rpc(name);
  if (error) console.error(`${name} failed:`, error.message);
  return data ?? [];
}

function recipientsOf(capsules: Capsule[], message: (c: Capsule) => Pick<PushMessage, 'title' | 'body'>) {
  return capsules.flatMap((c) =>
    c.members.filter((m) => m.token).map((m) => ({
      capsuleId: c.id,
      userId: m.user_id,
      message: { to: m.token!, ...message(c), data: { capsuleId: c.id }, sound: 'default' as const },
    }))
  );
}

// Capsules stay on a lease until their pushes are out, so a run that dies here
// is repeated 5 minutes later.
async function unlockBatch(counts: { notified: number }): Promise<number> {
  const capsules = await claim('claim_unlock_pushes');
  if (capsules.length === 0) return 0;
  const recipients = recipientsOf(capsules, (c) => openedPush(c, c.from_schedule ? c.group_name : null));
  const outcomes = await pushToUsers(supabase, recipients);
  counts.notified += recipients.length;

  // A capsule none of whose pushes got through stays on its lease.
  const failed = new Set(recipients.map((r) => r.capsuleId));
  recipients.forEach((r, i) => { if (outcomes[i] !== 'failed') failed.delete(r.capsuleId); });
  const done = capsules.map((c) => c.id).filter((id) => !failed.has(id));

  for (let attempt = 1; attempt <= 3 && done.length; attempt++) {
    const { error } = await supabase.rpc('finish_unlock_pushes', { p_capsule_ids: done });
    if (!error) break;
    console.error('finish_unlock_pushes failed:', error.message);
  }
  return capsules.length;
}

// Countdown reminders (1d / 1h / 10m before unlock), one per capsule per run.
async function reminderBatch(counts: { reminded: number }): Promise<number> {
  const capsules = await claim('claim_unlock_reminders');
  const recipients = recipientsOf(capsules, (c) => ({
    title: '⏳ Capsule unlocking soon',
    body: `"${c.title}" unlocks ${formatRemaining(new Date(c.unlock_at).getTime() - Date.now())}.`,
  }));
  await pushToUsers(supabase, recipients);
  counts.reminded += recipients.length;
  return capsules.length;
}

Deno.serve(async (req) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  return respondThenRun(async () => {
    const until = Date.now() + RUN_BUDGET_MS;
    const counts = { unlocked: 0, reminded: 0, notified: 0 };

    // Open what is due. Capsules a member's phone already opened are picked up
    // below all the same.
    counts.unlocked = await drain(until, async () => {
      const { data, error } = await supabase.rpc('open_due_capsules');
      if (error) console.error('open_due_capsules failed:', error.message);
      return data ?? 0;
    });

    await drain(until, () => unlockBatch(counts));

    // Isolated so a failure here never affects unlocks.
    try {
      await drain(until, () => reminderBatch(counts));
    } catch (e) {
      console.error('reminders failed:', e instanceof Error ? e.message : e);
    }

    return counts;
  });
});
