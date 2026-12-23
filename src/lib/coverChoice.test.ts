// Run with: npx tsx src/lib/coverChoice.test.ts
import assert from 'node:assert/strict';
import { chooseCovers, needsPhotoCover, ownerCoverKey, CoverSource } from './coverChoice';

const nobody = new Set<string>();
const blockedOwner = new Set(['u1']);
const cover = (key: string) => ({ url: `https://signed/${key}`, cacheKey: key });

const row = (over: Partial<CoverSource> = {}): CoverSource => ({
  id: 'c1', owner_id: 'u1', cover_key: 'c1/cover/a.jpg', status: 'active', ...over,
});
const locked = row();
const opened = row({ status: 'unlocked' });
const signed = new Map([['c1/cover/a.jpg', cover('c1/cover/a.jpg')]]);
const photos = { c1: cover('c1/photo.jpg') };
const none = new Map<string, ReturnType<typeof cover>>();

// The owner's cover shows while locked and after opening, ahead of any photo.
assert.deepEqual(chooseCovers([locked], signed, photos, nobody), { c1: cover('c1/cover/a.jpg') });
assert.deepEqual(chooseCovers([opened], signed, photos, nobody), { c1: cover('c1/cover/a.jpg') });
assert.equal(ownerCoverKey(locked, nobody), 'c1/cover/a.jpg');
assert.equal(needsPhotoCover(opened, nobody), false);

// A blocked owner's cover is hidden: gradient while locked, a photo once opened.
assert.equal(ownerCoverKey(locked, blockedOwner), null);
assert.equal(needsPhotoCover(locked, blockedOwner), false);
assert.equal(needsPhotoCover(opened, blockedOwner), true);
assert.deepEqual(chooseCovers([locked], signed, photos, blockedOwner), {});
assert.deepEqual(chooseCovers([opened], signed, photos, blockedOwner), { c1: cover('c1/photo.jpg') });

// Surprise mode: no owner cover and locked means gradient, even if a photo turns up.
const bare = row({ cover_key: null });
assert.equal(needsPhotoCover(bare, nobody), false);
assert.deepEqual(chooseCovers([bare], none, photos, nobody), {});

// Opened without an owner cover: its newest photo, or the gradient when it has none.
const bareOpened = row({ cover_key: null, status: 'unlocked' });
assert.equal(needsPhotoCover(bareOpened, nobody), true);
assert.deepEqual(chooseCovers([bareOpened], none, photos, nobody), { c1: cover('c1/photo.jpg') });
assert.deepEqual(chooseCovers([bareOpened], none, {}, nobody), {});

// A cover that failed to sign: gradient while locked. Opened uses a photo if one
// was supplied, though none is requested for a capsule that has an owner cover.
assert.deepEqual(chooseCovers([locked], none, photos, nobody), {});
assert.deepEqual(chooseCovers([opened], none, {}, nobody), {});
assert.deepEqual(chooseCovers([opened], none, photos, nobody), { c1: cover('c1/photo.jpg') });

// A list at once: each capsule gets its own, keyed by capsule id.
assert.deepEqual(
  chooseCovers(
    [
      locked,
      row({ id: 'c2', cover_key: null, status: 'unlocked' }),
      row({ id: 'c3', cover_key: null }),
    ],
    signed,
    { c2: cover('c2/photo.jpg'), c3: cover('c3/photo.jpg') },
    nobody,
  ),
  { c1: cover('c1/cover/a.jpg'), c2: cover('c2/photo.jpg') },
);

console.log('coverChoice: all assertions passed');
