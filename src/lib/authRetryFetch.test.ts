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

  // Auth endpoints are never intercepted, or renewing could wait on itself.
  h = harness();
  assert.equal((await h.call('https://x.supabase.co/auth/v1/token')).status, 401);
  assert.equal(h.refreshes(), 0);

  console.log('authRetryFetch: all assertions passed');
}

main().catch(e => { console.error(e); process.exit(1); });
