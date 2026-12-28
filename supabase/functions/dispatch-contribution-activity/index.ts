import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireCronSecret } from '../_shared/cronAuth.ts';
import { drain, respondThenRun, RUN_BUDGET_MS } from '../_shared/cronRun.ts';
import { pushToUsers } from '../_shared/expoPush.ts';
import { contributionSummary, contributionTitle } from '../_shared/contributionText.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

type Activity = {
  capsule_id: string;
  title: string;
  uploader_name: string | null;
  photo_count: number;
  video_count: number;
  members: { user_id: string; token: string | null }[];
};

Deno.serve(async (req) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  return respondThenRun(async () => {
    const counts = { claimed: 0, notified: 0 };
    await drain(Date.now() + RUN_BUDGET_MS, async () => {
      const { data, error } = await supabase.rpc('claim_contribution_activity');
      if (error) console.error('claim_contribution_activity failed:', error.message);
      const due: Activity[] = data ?? [];
      const recipients = due.flatMap((a) => {
        // photo_count counts every item; video_count is the video subset.
        const title = contributionTitle(a.photo_count, a.video_count);
        const body = `${a.uploader_name ?? 'Someone'} added ${contributionSummary(a.photo_count, a.video_count)} to "${a.title}"`;
        counts.notified += a.members.length;
        return a.members.filter((m) => m.token).map((m) => ({
          userId: m.user_id,
          message: { to: m.token!, title, body, data: { capsuleId: a.capsule_id }, sound: 'default' as const },
        }));
      });
      await pushToUsers(supabase, recipients);
      counts.claimed += due.length;
      return due.length;
    });
    return counts;
  });
});
