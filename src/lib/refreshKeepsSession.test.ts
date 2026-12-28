import assert from 'node:assert/strict';
import { GoTrueClient } from '@supabase/auth-js';
import { createAuthRetryFetch } from './authRetryFetch';

// Drives the real auth client: whether it keeps or deletes a stored session is
// its decision, and it treats a 429 or 500 on refresh as "delete".
console.error = () => {};
console.warn = () => {};

const KEY = 'sb-x-auth-token';
const now = Math.floor(Date.now() / 1000);
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const session = (exp: number) => ({
  access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', exp })}.sig`,
  refresh_token: 'rt',
  expires_in: 3600,
  expires_at: exp,
  token_type: 'bearer',
  user: { id: 'u1' },
});
const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' },
  });

/** Launches with a token two hours stale against a server giving `replies` in turn. */
async function launch(replies: Array<() => Response>) {
  const stored = new Map([[KEY, JSON.stringify(session(now - 7200))]]);
  let calls = 0;
  const events: string[] = [];
  const client = new GoTrueClient({
    url: 'https://x.supabase.co/auth/v1',
    storageKey: KEY,
    storage: {
      getItem: async k => stored.get(k) ?? null,
      setItem: async (k, v) => { stored.set(k, v); },
      removeItem: async k => { stored.delete(k); },
    },
    fetch: createAuthRetryFetch({
      fetch: async () => replies[Math.min(calls++, replies.length - 1)](),
      currentToken: async () => null,
      refreshToken: async () => null,
    }),
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
  });
  client.onAuthStateChange(event => { events.push(event); });
  await client.initialize();
  const { data } = await client.getSession();
  await client.stopAutoRefresh();
  return { events, user: data.session?.user.id ?? null, kept: stored.has(KEY) };
}

async function main() {
  const success = () => json(200, session(now + 3600));

  // Rate limited or a server fault once: still signed in.
  for (const status of [429, 500]) {
    const r = await launch([() => json(status, { code: 'x', message: 'x' }), success]);
    assert.ok(!r.events.includes('SIGNED_OUT'), `${status} signed the user out`);
    assert.equal(r.kept, true);
    assert.equal(r.user, 'u1');
  }

  // A revoked refresh token must still sign out and clear storage.
  const r = await launch([() => json(400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' })]);
  assert.ok(r.events.includes('SIGNED_OUT'));
  assert.equal(r.kept, false);
  assert.equal(r.user, null);

  console.log('refreshKeepsSession: all assertions passed');
}

main().then(() => process.exit(0), e => { process.stderr.write(`${e?.stack ?? e}\n`); process.exit(1); });
