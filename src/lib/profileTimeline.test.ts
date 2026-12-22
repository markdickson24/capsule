// Run with: npx tsx src/lib/profileTimeline.test.ts
import assert from 'node:assert/strict';
import {
  openedCapsules, chooseSealed, sealedCard, pickTiles, mosaicLayout, buildSections,
  friendsLabel, visibleFriends, isStale, ProfileCapsuleRow, MediaRow, SectionMedia,
} from './profileTimeline';

// Local-time constructor keeps month headings identical in every timezone.
const NOW = new Date(2026, 11, 10, 12, 0, 0).getTime();
const M = 60_000, H = 60 * M, D = 24 * H;
const at = (offset: number) => new Date(NOW + offset).toISOString();
const local = (y: number, m: number, d: number) => new Date(y, m, d, 12).toISOString();
const none = new Set<string>();

const row = (over: Partial<ProfileCapsuleRow> = {}): ProfileCapsuleRow => ({
  id: 'c1', title: 'Trip', status: 'active', unlock_at: at(6 * D + 4 * H), unlock_mode: 'time',
  contribution_start_at: null, created_at: at(-4 * D), unlocked_at: null, archived_at: null, ...over,
});
const open = (id: string, unlockedAt: string, over: Partial<ProfileCapsuleRow> = {}) =>
  row({ id, title: id, status: 'unlocked', unlocked_at: unlockedAt, unlock_at: unlockedAt, ...over });

// Timeline: opened only, newest unlocked_at first, archived ones included.
assert.deepEqual(
  openedCapsules([
    open('old', local(2026, 5, 1)),
    row({ id: 'locked' }),
    open('new', local(2026, 6, 1), { archived_at: at(-D) }),
  ]).map(c => c.id),
  ['new', 'old'],
);
// Same instant: stable by id, so paging never shuffles.
assert.deepEqual(openedCapsules([open('b', at(-D)), open('a', at(-D))]).map(c => c.id), ['a', 'b']);
// A proximity capsule without unlocked_at never uses its placeholder unlock_at.
assert.equal(
  openedCapsules([open('p', at(-D), { unlocked_at: null, unlock_mode: 'proximity', unlock_at: local(2099, 0, 1) })])[0].openedAt,
  at(-4 * D),
);
assert.equal(openedCapsules([open('t', at(-D), { unlocked_at: null })])[0].openedAt, at(-D));

// Sealed card: soonest dated locked capsule; together and opened ones lose.
assert.deepEqual(
  chooseSealed([
    row({ id: 'later', unlock_at: at(20 * D) }),
    row({ id: 'prox', unlock_mode: 'proximity', unlock_at: at(D) }),
    row({ id: 'soon', title: 'Outer Banks Trip' }),
    open('done', at(-D)),
  ], NOW),
  { kind: 'dated', id: 'soon', title: 'Outer Banks Trip', targetAt: at(6 * D + 4 * H) },
);
// Contributions not started yet: still counts to unlock_at, not the start date.
assert.deepEqual(
  chooseSealed([row({ contribution_start_at: at(D) })], NOW),
  { kind: 'dated', id: 'c1', title: 'Trip', targetAt: at(6 * D + 4 * H) },
);
// "both" mode has a real date.
assert.equal(chooseSealed([row({ unlock_mode: 'both' })], NOW)?.kind, 'dated');
// Only proximity: no date anywhere, even before contributions start.
assert.deepEqual(
  chooseSealed([row({ unlock_mode: 'proximity', contribution_start_at: at(D) })], NOW),
  { kind: 'together', id: 'c1', title: 'Trip' },
);
// Archived locked capsules are skipped; nothing locked hides the card.
assert.equal(chooseSealed([row({ archived_at: at(-D) }), open('done', at(-D))], NOW), null);
assert.equal(chooseSealed([], NOW), null);

const dated = chooseSealed([row()], NOW)!;
assert.deepEqual(sealedCard(dated, 41, NOW), {
  title: 'Trip', subtitle: '41 memories sealed', countdown: '6d 4h', caption: 'to open',
});
assert.equal(sealedCard(dated, 1, NOW).subtitle, '1 memory sealed');
assert.equal(sealedCard(dated, 0, NOW).subtitle, 'No memories yet');
assert.equal(sealedCard(dated, null, NOW).subtitle, null); // count query failed
// At zero, before the unlock cron has run.
assert.deepEqual(
  [sealedCard(dated, 3, NOW + 7 * D).countdown, sealedCard(dated, 3, NOW + 7 * D).caption],
  ['Unlocking…', null],
);
assert.deepEqual(sealedCard({ kind: 'together', id: 'c1', title: 'Trip' }, 41, NOW), {
  title: 'Trip', subtitle: "Opens when you're all together", countdown: null, caption: null,
});

// Tiles: newest 3, photos fall back to storage_key, videos without a thumbnail are skipped.
const item = (id: string, over: Partial<MediaRow> = {}): MediaRow => ({
  id, uploader_id: 'u1', media_type: 'photo', storage_key: `${id}.jpg`, thumbnail_key: `${id}-t.jpg`,
  uploaded_at: at(-D), ...over,
});
assert.deepEqual(
  pickTiles([
    item('a', { uploaded_at: at(-5 * D) }),
    item('v', { media_type: 'video', thumbnail_key: null, uploaded_at: at(0) }),
    item('old', { thumbnail_key: null, uploaded_at: at(-2 * D) }),
    item('blocked', { uploader_id: 'bad', uploaded_at: at(0) }),
    item('vid', { media_type: 'video', uploaded_at: at(-D) }),
    item('z', { uploaded_at: at(-9 * D) }),
  ], new Set(['bad'])),
  [
    { id: 'vid', key: 'vid-t.jpg', isVideo: true, uploaderId: 'u1' },
    { id: 'old', key: 'old.jpg', isVideo: false, uploaderId: 'u1' },
    { id: 'a', key: 'a-t.jpg', isVideo: false, uploaderId: 'u1' },
  ],
);
// A deleted account's photos (null uploader) still show.
assert.equal(pickTiles([item('x', { uploader_id: null })], new Set(['bad'])).length, 1);

// Three-item sections alternate large-left and three-across.
assert.equal(mosaicLayout(3, 0), 'large-left');
assert.equal(mosaicLayout(3, 1), 'three');
assert.equal(mosaicLayout(3, 2), 'large-left');
assert.equal(mosaicLayout(2, 0), 'two');
assert.equal(mosaicLayout(1, 1), 'one');

const media = (n: number, uploaderId = 'u1', total = n): SectionMedia => ({
  total,
  tiles: Array.from({ length: n }, (_, i) => ({ id: `m${i}`, key: `k${i}`, url: `https://x/${i}`, isVideo: false, uploaderId })),
});
const opened = openedCapsules([
  open('jul-empty', local(2026, 6, 30)),
  open('jul-a', local(2026, 6, 20)),
  open('jul-b', local(2026, 6, 10)),
  open('jun', local(2026, 5, 5)),
  open('jun-two', local(2026, 5, 4)),
  open('dec25', local(2025, 11, 5)),
  open('jul25', local(2025, 6, 5)),
  open('unloaded', local(2025, 0, 5)),
]);
const sections = buildSections(opened, {
  'jul-empty': media(1, 'bad', 7), // only blocked uploaders: no empty gap
  'jul-a': media(3, 'u1', 48),
  'jul-b': media(3),
  jun: media(2),
  'jun-two': media(3),
  dec25: media(1),
  jul25: media(1),
}, new Set(['bad']), NOW);
// The next capsule carries the month heading when the first one is skipped.
assert.deepEqual(
  sections.map(s => [s.id, s.heading, s.layout]),
  [
    ['jul-a', 'July', 'large-left'],
    ['jul-b', null, 'three'],
    ['jun', 'June', 'two'],
    ['jun-two', null, 'large-left'],
    ['dec25', 'December 2025', 'one'],
    // Same month as a heading above, different year.
    ['jul25', 'July 2025', 'one'],
  ],
);
assert.equal(sections[0].count, 48);
assert.equal(sections[0].title, 'jul-a');

// An owner cover leads its section without changing the section's shape.
const covered = openedCapsules([open('c', local(2026, 6, 1), { cover_key: 'c/cover/a.jpg', owner_id: 'o' })]);
const signed = { 'c/cover/a.jpg': { url: 'https://cover', cacheKey: 'c/cover/a.jpg' } };
const [withCover] = buildSections(covered, { c: media(2) }, none, NOW, signed);
assert.deepEqual([withCover.tiles.map(t => t.url), withCover.layout], [['https://cover', 'https://x/1'], 'two']);
// Not signed yet: the photos, as before.
assert.equal(buildSections(covered, { c: media(2) }, none, NOW)[0].tiles[0].url, 'https://x/0');
// The sealed card carries the cover too.
assert.equal(chooseSealed([row({ cover_key: 'c1/cover/a.jpg' })], NOW)?.coverKey, 'c1/cover/a.jpg');

assert.equal(friendsLabel(12), '12 friends');
assert.equal(friendsLabel(1), '1 friend');
assert.equal(friendsLabel(0), 'Friends');
assert.equal(friendsLabel(null), 'Friends'); // query failed: never "0 friends"

const friends = [{ id: 'a' }, { id: 'bad' }];
assert.deepEqual(visibleFriends(friends, new Set(['bad'])), [{ id: 'a' }]);
assert.equal(visibleFriends(null, none), null);

// Refetch on focus: never loaded, signed URLs ageing, or the countdown ran out.
assert.equal(isStale(null, null, NOW), true);
assert.equal(isStale(NOW - M, null, NOW), false);
assert.equal(isStale(NOW - 16 * M, null, NOW), true);
assert.equal(isStale(NOW - M, at(-1), NOW), true);
assert.equal(isStale(NOW - M, at(D), NOW), false);

console.log('profileTimeline: all assertions passed');
