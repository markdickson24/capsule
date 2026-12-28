import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireCronSecret } from '../_shared/cronAuth.ts';
import { drain, respondThenRun, RUN_BUDGET_MS } from '../_shared/cronRun.ts';
import { pushToUsers } from '../_shared/expoPush.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

type Push = {
  user_id: string;
  token: string;
  capsule_id: string;
  type: 'superlative_suggested' | 'superlative_closing_soon' | 'superlative_won';
  title: string | null;
};

function buildPayload(row: Push): { title: string; body: string } {
  const capsuleTitle = row.title ?? 'a capsule';
  switch (row.type) {
    case 'superlative_suggested':
      return {
        title: '🏆 New award category',
        body: `Someone suggested an award in "${capsuleTitle}". Upvote it to start voting.`,
      };
    case 'superlative_closing_soon':
      return {
        title: '⏰ 2 hours left to vote',
        body: `Voting on "${capsuleTitle}" closes in 2 hours.`,
      };
    case 'superlative_won':
      return {
        title: '🏆 You won an award!',
        body: `Check out your win in "${capsuleTitle}".`,
      };
  }
}

Deno.serve(async (req) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  return respondThenRun(async () => {
    const counts = { claimed: 0, pushed: 0 };
    counts.claimed = await drain(Date.now() + RUN_BUDGET_MS, async () => {
      const { data, error } = await supabase.rpc('claim_award_pushes');
      if (error) {
        console.error('claim_award_pushes failed:', error.message);
        return 0;
      }
      await pushToUsers(supabase, (data.pushes as Push[]).map((p) => ({
        userId: p.user_id,
        message: {
          to: p.token,
          ...buildPayload(p),
          data: { capsuleId: p.capsule_id, type: p.type },
          sound: 'default' as const,
        },
      })));
      counts.pushed += data.pushes.length;
      return data.claimed;
    });
    return counts;
  });
});
