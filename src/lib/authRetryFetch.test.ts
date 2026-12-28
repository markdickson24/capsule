import assert from 'node:assert/strict';
import { createAuthRetryFetch } from './authRetryFetch';

const REST = 'https://x.supabase.co/rest/v1/capsules?select=id';
const expired = () => new Response(JSON.stringify({ code: 'PGRST303', message: 'JWT expired' }), { status: 401 });
const ok = () => new Response('[]', { status: 200 });

// A server that only accepts `good`, plus a session holding whatever `current` is.
function harness(opts: { current?: string; next?: string | null; reply?: () => Response } = {}) {
  const sent: string[] = [];
  let refreshes = 0;
  let current: string | null = opts.current ?? 'old';
  const fetch = createAuthRetryFetch({
    fetch: (async (_url: any, init: any) => {
      const token = new Headers(init?.headers).get('Authorization')!.slice(7);
      sent.push(token);
      if (opts.reply) return opts.reply();
      return token === 'new' ? ok() : expired();
    }) as typeof globalThis.fetch,
    currentToken: async () => current,
    refreshToken: async () => {
      refreshes += 1;
      await new Promise(r => setTimeout(r, 5));
      current = opts.next === undefined ? 'new' : opts.next;
      return current;
    },
  });
  const call = (url = REST, token = 'old') => fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  return { call, sent, refreshes: () => refreshes };
}

async function main() {
  // Foreground with a token that expired while away: renew, retry, caller sees data.
  let h = harness();
  assert.equal((await h.call()).status, 200);
  assert.deepEqual(h.sent, ['old', 'new']);

  // A screen firing many queries at once must renew once, not once per query.
  h = harness();
  const all = await Promise.all(Array.from({ length: 20 }, () => h.call()));
  assert.ok(all.every(r => r.status === 200));
  assert.equal(h.refreshes(), 1);

  // A straggler sent with the old token after someone else renewed: reuse, don't renew.
  h = harness({ current: 'new' });
  assert.equal((await h.call()).status, 200);
  assert.equal(h.refreshes(), 0);

  // Offline or signed out: renewal yields nothing, hand back the original 401 with its body intact.
  h = harness({ next: null });
  let res = await h.call();
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, 'PGRST303');
  assert.equal(h.sent.length, 1);

  // Retry at most once, even if the new token is rejected too.
  h = harness({ reply: expired });
  assert.equal((await h.call()).status, 401);
  assert.equal(h.sent.length, 2);

  // Any other 401 (permissions) is not an expiry and must not renew.
  h = harness({ reply: () => new Response(JSON.stringify({ code: '42501' }), { status: 401 }) });
  assert.equal((await h.call()).status, 401);
  assert.equal(h.refreshes(), 0);

  // Auth endpoints never trigger a renewal, or renewing could wait on itself.
  h = harness();
  assert.equal((await h.call('https://x.supabase.co/auth/v1/token')).status, 401);
  assert.equal(h.refreshes(), 0);

  // A rate-limited or failing token refresh is reported as 503, which auth-js
  // retries; anything it treats as fatal would delete the stored session.
  const AUTH = 'https://x.supabase.co/auth/v1/token';
  const status = async (url: string, code: number) => {
    const reply = () => new Response('{}', { status: code });
    return (await harness({ reply }).call(url)).status;
  };
  for (const code of [402, 408, 429, 500, 502, 522]) {
    assert.equal(await status(`${AUTH}?grant_type=refresh_token`, code), 503);
  }
  // A revoked or invalid token is a real answer and must still sign out.
  for (const code of [200, 400, 401, 403]) {
    assert.equal(await status(`${AUTH}?grant_type=refresh_token`, code), code);
  }
  // Sign-in errors reach the screen as they are.
  assert.equal(await status(`${AUTH}?grant_type=password`, 429), 429);
  assert.equal(await status(`${AUTH}?grant_type=pkce`, 500), 500);
  assert.equal(await status(REST, 500), 500);

  console.log('authRetryFetch: all assertions passed');
}

main().catch(e => { console.error(e); process.exit(1); });
