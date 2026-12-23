// Run with: npx tsx src/lib/joinCover.test.ts
// Who the join-cover edge function answers, and what it will sign.
import assert from 'node:assert/strict';
import { handleJoinCover, JoinCoverDeps } from '../../supabase/functions/_shared/joinCover';

const CAP = '44444444-4444-4444-4444-444444444444';
const OTHER = '55555555-5555-5555-5555-555555555555';
const signed: [string, number][] = [];

const deps = (key: string | null, over: Partial<JoinCoverDeps> = {}): JoinCoverDeps => ({
  userId: async token => (token === 'user-token' ? 'user-1' : null),
  coverKey: async () => key,
  sign: async (k, seconds) => { signed.push([k, seconds]); return 'https://signed.example/x'; },
  ...over,
});
const post = (body: unknown, authorization: string | null = 'Bearer user-token', method = 'POST') =>
  ({ method, authorization, json: async () => body });
const ask = (key: string | null, body: unknown = { capsule_id: CAP }) => handleJoinCover(post(body), deps(key));

async function main() {
  // Signed out, or only the public anon key (it passes the gateway but is nobody).
  for (const auth of [null, 'Bearer anon-key', 'user-token']) {
    assert.equal((await handleJoinCover(post({ capsule_id: CAP }, auth), deps(`${CAP}/cover/a.jpg`))).status, 401);
  }
  assert.equal((await handleJoinCover(post({}, 'Bearer user-token', 'GET'), deps(null))).status, 405);
  // Not a capsule id.
  for (const body of [{}, { capsule_id: 'abc' }, { capsule_id: 5 }, null, { capsule_id: `${CAP}/cover` }]) {
    assert.equal((await ask(null, body)).status, 400);
  }
  // Unknown capsule and capsule without a cover look the same.
  assert.deepEqual(await ask(null), { status: 200, body: { url: null } });
  // A stored path pointing anywhere else is never signed.
  for (const key of [`${OTHER}/cover/a.jpg`, `${CAP}/a.jpg`, `${CAP}/cover/../a.jpg`]) {
    assert.deepEqual(await ask(key), { status: 200, body: { url: null } });
  }
  assert.equal(signed.length, 0);
  // The current cover, for ten minutes; the reply carries no path.
  assert.deepEqual(await ask(`${CAP}/cover/a.jpg`), { status: 200, body: { url: 'https://signed.example/x' } });
  assert.deepEqual(signed, [[`${CAP}/cover/a.jpg`, 600]]);
  // Storage or the database failing says nothing about why.
  const broken = async () => { throw new Error('secret detail'); };
  for (const over of [{ sign: broken }, { coverKey: broken }]) {
    assert.deepEqual(
      await handleJoinCover(post({ capsule_id: CAP }), deps(`${CAP}/cover/a.jpg`, over)),
      { status: 500, body: { error: 'unavailable' } },
    );
  }
  console.log('joinCover: all assertions passed');
}
main().catch(err => { console.error(err); process.exit(1); });
