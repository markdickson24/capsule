import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireCronSecret } from '../_shared/cronAuth.ts';
import { drain, respondThenRun, RUN_BUDGET_MS } from '../_shared/cronRun.ts';
import { pushToUsers } from '../_shared/expoPush.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

type Nudge = {
  user_id: string;
  token: string | null;
  capsule_id: string;
  title: string;
  deadline: string;
  top_name: string | null;
  top_count: number | null;
};

// Phrase the deadline from the actual remaining ms, so the copy is correct
// regardless of exactly which minute the tier fired (mirrors unlock-capsules'
// formatRemaining).
function formatDeadline(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  const days = Math.round(ms / (24 * 60 * 60 * 1000));
  if (days <= 1) return 'tomorrow';
  return `in ${days} days`;
}

function copyFor(n: Nudge): { title: string; body: string } {
  if (n.top_count) {
    const word = n.top_count === 1 ? 'photo' : 'photos';
    return {
      title: "⏰ Don't be left out",
      body: `${n.top_name} added ${n.top_count} ${word} to "${n.title}" — you haven't added any yet. Locks ${formatDeadline(n.deadline)}.`,
    };
  }
  return {
    title: '⏰ Add your photos',
    body: `Nobody's added photos to "${n.title}" yet — don't be the one holding it up! Locks ${formatDeadline(n.deadline)}.`,
  };
}

Deno.serve(async (req) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  return respondThenRun(async () => {
    let reminded = 0;
    await drain(Date.now() + RUN_BUDGET_MS, async () => {
      const { data, error } = await supabase.rpc('claim_contribution_nudges');
      if (error) console.error('claim_contribution_nudges failed:', error.message);
      const nudges: Nudge[] = data ?? [];
      await pushToUsers(supabase, nudges.filter((n) => n.token).map((n) => ({
        userId: n.user_id,
        message: { to: n.token!, ...copyFor(n), data: { capsuleId: n.capsule_id }, sound: 'default' as const },
      })));
      reminded += nudges.length;
      return nudges.length;
    });
    return { reminded };
  });
});
