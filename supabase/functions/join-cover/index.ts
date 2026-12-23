import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { handleJoinCover } from '../_shared/joinCover.ts';

// The cover picture for someone who holds an invite but isn't a member yet.
// A function, not a storage policy: a policy can't know the caller holds the
// invite, so loosening one would open every cover to every account. Holding the
// capsule's id already unlocks its title and owner in capsule_join_preview; this
// adds the current cover for the same proof.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const { status, body } = await handleJoinCover(
    { method: req.method, authorization: req.headers.get('Authorization'), json: () => req.json() },
    {
      userId: async token => (await admin.auth.getUser(token)).data.user?.id ?? null,
      coverKey: async capsuleId => {
        const { data, error } = await admin.from('capsules').select('cover_key').eq('id', capsuleId).maybeSingle();
        if (error) throw error;
        return data?.cover_key ?? null;
      },
      sign: async (key, seconds) => {
        const { data, error } = await admin.storage.from('capsule-media').createSignedUrl(key, seconds);
        if (error) throw error;
        return data.signedUrl;
      },
    },
  );
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
});
