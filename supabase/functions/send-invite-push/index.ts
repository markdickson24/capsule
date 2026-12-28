import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { pushToUsers } from '../_shared/expoPush.ts';

// Sends the "you were invited" push notification server-side, so the client
// never needs read access to other users' push_token. Invoked by the inviter
// right after the capsule_members row is inserted.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

function json(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  // Identify the caller from their JWT.
  const jwt = req.headers.get('Authorization')?.replace('Bearer ', '');
  const { data: { user } } = await admin.auth.getUser(jwt);
  if (!user) return json({ error: 'Unauthorized' }, 401);

  let capsuleId: string, inviteeId: string;
  try {
    ({ capsuleId, inviteeId } = await req.json());
  } catch {
    return json({ error: 'Invalid body' }, 400);
  }
  if (!capsuleId || !inviteeId) return json({ error: 'Missing capsuleId or inviteeId' }, 400);

  // Ownership, blocks, limits and the one-push-per-invite stamp all live in SQL.
  const { data: claim, error } = await admin.rpc('claim_invite_push', {
    p_inviter: user.id,
    p_capsule_id: capsuleId,
    p_invitee: inviteeId,
  });
  if (error) {
    console.error('claim_invite_push failed:', error.message);
    return json({ error: 'Internal error' }, 500);
  }
  if (claim.status === 'forbidden') return json({ error: 'Forbidden' }, 403);
  if (claim.status === 'limited') {
    return json({ error: 'Too many invite pushes for this capsule — try again shortly' }, 429);
  }
  // Not eligible, blocked or no push token: the caller cannot tell which.
  if (claim.status !== 'send') return json({ sent: false });

  // Title is always a fixed, app-branded string; names the user typed stay in
  // the body. A group capsule has nothing to accept, hence the other wording.
  const [outcome] = await pushToUsers(admin, [{
    userId: inviteeId,
    message: {
      to: claim.token,
      title: claim.is_group ? 'New group capsule' : 'You were invited to a Capsule!',
      body: claim.is_group
        ? `A new capsule was started for ${claim.group_name ?? 'your group'} — add your memories!`
        : `${claim.inviter_name ?? 'Someone'} invited you to "${claim.title}"`,
      data: { screen: 'Notifications' },
      sound: 'default',
    },
  }]);

  return json({ sent: outcome === 'ok' });
});
