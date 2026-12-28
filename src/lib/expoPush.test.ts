// Run with: npx tsx src/lib/expoPush.test.ts
import assert from 'node:assert/strict';
import { drain, respondThenRun } from '../../supabase/functions/_shared/cronRun';
import { pushToUsers, sendExpoPush, type PushMessage } from '../../supabase/functions/_shared/expoPush';

const token = (n: number | string) => `ExponentPushToken[${n}]`;
const message = (to: string): PushMessage => ({ to, title: 't', body: 'b', data: {}, sound: 'default' });
const many = (n: number) => Array.from({ length: n }, (_, i) => message(token(i)));
const answer = (status: number, body: unknown, headers = {}) => new Response(JSON.stringify(body), { status, headers });

let requests: { to: string }[][] = [];
function expo(reply: (batch: { to: string }[], n: number) => Response | Promise<Response>) {
  requests = [];
  (globalThis as any).fetch = async (_url: string, init: { body: string }) => {
    const batch = JSON.parse(init.body);
    requests.push(batch);
    return reply(batch, requests.length);
  };
}
const ok = (batch: unknown[]) => answer(200, { data: batch.map(() => ({ status: 'ok', id: 'x' })) });

const logged: string[] = [];
console.error = (...args: unknown[]) => { logged.push(args.join(' ')); };

async function main() {
  // A 250-person capsule opens: Expo refuses more than 100 in one request.
  expo(ok);
  let r = await sendExpoPush(many(250));
  assert.deepEqual(requests.map((b) => b.length), [100, 100, 50]);
  assert.ok(r.outcomes.every((o) => o === 'ok'));

  // Never above Expo's 600 a second for the project.
  const t0 = Date.now();
  await sendExpoPush(many(500));
  assert.ok(Date.now() - t0 >= 780, `500 messages went out in ${Date.now() - t0} ms`);

  // Expo is busy, then recovers: the same request goes again and counts once.
  expo((b, n) => (n === 1 ? answer(429, { errors: [{ code: 'TOO_MANY_REQUESTS' }] }) : ok(b)));
  r = await sendExpoPush(many(2));
  assert.equal(requests.length, 2);
  assert.deepEqual(r.outcomes, ['ok', 'ok']);

  // Expo is down: three tries, then the caller is told nothing was delivered.
  expo(() => answer(503, {}));
  r = await sendExpoPush(many(1));
  assert.equal(requests.length, 3);
  assert.deepEqual(r.outcomes, ['failed']);

  // One request failing for good does not take the others with it.
  expo((b, n) => (n === 1 ? answer(400, { errors: [{ code: 'VALIDATION_ERROR' }] }) : ok(b)));
  r = await sendExpoPush(many(150));
  assert.equal(requests.length, 2, 'a 400 is not retried');
  assert.equal(r.outcomes.filter((o) => o === 'ok').length, 50);

  // Someone wrote another app's token into their profile: everyone else still gets theirs.
  expo((b, n) => (n === 1
    ? answer(400, { errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS', details: { '@me/capsule': [token(0), token(1)], '@x/other': [token(2)] } }] })
    : ok(b)));
  r = await sendExpoPush(many(3));
  assert.deepEqual(requests.slice(1).map((b) => b.map((m) => m.to)), [[token(0), token(1)], [token(2)]]);
  assert.deepEqual(r.outcomes, ['ok', 'ok', 'ok']);

  // ...or text that is no token at all.
  expo(ok);
  r = await sendExpoPush([message('hello'), message(token(1))]);
  assert.deepEqual(requests, [[message(token(1))]]);
  assert.deepEqual(r.outcomes, ['rejected', 'ok']);

  // A deleted app: that token is forgotten, for that user only.
  const calls: unknown[] = [];
  const db = { rpc: async (name: string, args: unknown) => { calls.push([name, args]); return { error: null }; } };
  expo((b) => answer(200, { data: b.map((m) => (m.to === token(1)
    ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: 'x' })) }));
  const outcomes = await pushToUsers(db, [{ userId: 'a', message: message(token(0)) }, { userId: 'b', message: message(token(1)) }]);
  assert.deepEqual(outcomes, ['ok', 'rejected']);
  assert.deepEqual(calls, [['clear_push_tokens', { p_user_ids: ['b'], p_tokens: [token(1)] }]]);
  assert.ok(!logged.join().includes('PushToken'), 'tokens are never logged');

  // Claims until nothing is left, or until the time is up.
  const left = [3, 2, 0];
  assert.equal(await drain(Date.now() + 1000, async () => left.shift()!), 5);
  assert.equal(await drain(Date.now() - 1, async () => 1), 0);

  // On Supabase the cron gets its answer at once and the work carries on.
  let kept: Promise<unknown> | undefined;
  let finish!: () => void;
  (globalThis as any).EdgeRuntime = { waitUntil: (p: Promise<unknown>) => { kept = p; } };
  const res = await respondThenRun(() => new Promise((resolve) => { finish = () => resolve({ done: 1 }); }));
  assert.deepEqual([res.status, await res.json()], [200, { started: true }]);
  finish();
  await kept;
  delete (globalThis as any).EdgeRuntime;
  assert.equal((await respondThenRun(async () => { throw new Error('x'); })).status, 500);

  console.log('expoPush: all assertions passed');
}
main().catch((e) => { console.log(e); process.exit(1); });
