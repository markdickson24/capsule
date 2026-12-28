import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireCronSecret } from '../_shared/cronAuth.ts';
import { drain, respondThenRun, RUN_BUDGET_MS } from '../_shared/cronRun.ts';
import { pushToUsers } from '../_shared/expoPush.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

type Capsule = { id: string; title: string; members: { user_id: string; token: string | null }[] };

Deno.serve(async (req) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  return respondThenRun(async () => {
    let notified = 0;
    // Each claim stamps a small batch and writes its Alerts rows, so a run that
    // dies loses the pushes of one batch at most.
    const claimed = await drain(Date.now() + RUN_BUDGET_MS, async () => {
      const { data, error } = await supabase.rpc('claim_capsule_starts');
      if (error) console.error('claim_capsule_starts failed:', error.message);
      const capsules: Capsule[] = data ?? [];
      notified += capsules.reduce((n, c) => n + c.members.length, 0);
      await pushToUsers(supabase, capsules.flatMap((c) =>
        c.members.filter((m) => m.token).map((m) => ({
          userId: m.user_id,
          message: {
            to: m.token!,
            title: '📸 Time to start adding photos',
            body: `"${c.title}" is open for photos now!`,
            data: { capsuleId: c.id },
            sound: 'default' as const,
          },
        }))
      ));
      return capsules.length;
    });
    return { claimed, notified };
  });
});
