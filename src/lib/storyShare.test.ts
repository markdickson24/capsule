import assert from 'node:assert/strict';
import {
  StoryPhoto, waitFor, waitWords, openedLabel, detailColumns, printLine, defaultPicks,
  formatsFor, reminderFor, myAward, fitSize,
} from './storyShare';

// A zone with daylight saving, whatever machine runs this.
process.env.TZ = 'America/New_York';

const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const span = (created_at: string, unlock_at: string) => waitFor({ created_at, unlock_at });
const days = (n: number) => ({ kind: 'days', days: n });
const short = { kind: 'short' };
const overnight = { kind: 'overnight' };

// The design's example: a month-long capsule.
assert.deepEqual(span(at(2026, 7, 15, 12), at(2026, 8, 14, 12)), days(30));
// Clocks spring forward inside the month (29.96 days of hours): still 30.
assert.deepEqual(span(at(2026, 2, 20, 12), at(2026, 3, 22, 12)), days(30));
// Exactly a day.
assert.deepEqual(span(at(2026, 6, 1, 12), at(2026, 6, 2, 12)), days(1));
// The 25-hour night the clocks fall back, 24 real hours on the same date.
assert.deepEqual(span(at(2026, 11, 1, 0), at(2026, 11, 1, 23)), days(1));
// Made one morning, opened the next midday (26 hours).
assert.deepEqual(span(at(2026, 6, 1, 10), at(2026, 6, 2, 12)), days(1));
// A party that opens after breakfast.
assert.deepEqual(span(at(2026, 6, 1, 20), at(2026, 6, 2, 9)), overnight);
// Started after midnight, before 1am, and opened at 5am.
assert.deepEqual(span(at(2026, 6, 2, 0, 30), at(2026, 6, 2, 5)), overnight);
// Over by 1am: not all night.
assert.deepEqual(span(at(2026, 6, 1, 22), at(2026, 6, 2, 1)), short);
// An afternoon hang.
assert.deepEqual(span(at(2026, 6, 1, 13), at(2026, 6, 1, 17)), short);
// Made weeks ahead, photos only from the start of the trip.
assert.deepEqual(waitFor({
  created_at: at(2026, 5, 1, 12), contribution_start_at: at(2026, 6, 1, 12), unlock_at: at(2026, 6, 4, 12),
}), days(3));
// Opened early by the owner, before the start date.
assert.deepEqual(waitFor({
  created_at: at(2026, 5, 1, 12), contribution_start_at: at(2026, 6, 1, 12), unlocked_at: at(2026, 5, 3, 12),
}), short);
// The real opening beats the scheduled one.
assert.deepEqual(waitFor({
  created_at: at(2026, 6, 1, 12), unlocked_at: at(2026, 6, 3, 12), unlock_at: at(2026, 6, 30, 12),
}), days(2));
// Proximity: unlock_at is a placeholder, so without unlocked_at the wait is unknown.
const proximity = { created_at: at(2026, 6, 1, 12), unlock_at: at(2099, 1, 1, 0), unlock_mode: 'proximity' };
assert.deepEqual(waitFor(proximity), short);
assert.deepEqual(waitFor({ ...proximity, unlocked_at: at(2026, 6, 5, 12) }), days(4));
// Missing or garbled dates.
assert.deepEqual(waitFor({}), short);
assert.deepEqual(waitFor({ created_at: 'nope', unlock_at: at(2026, 6, 1, 12) }), short);

// The usual card.
assert.deepEqual(waitWords({ kind: 'days', days: 30 }), {
  lead: 'We waited', big: '30 days', tail: 'to see these',
  line1: 'We waited 30 days', line2: 'to see these.', sticker: 'Worth the 30-day wait',
});
// A one-day capsule is singular.
assert.equal(waitWords({ kind: 'days', days: 1 }).big, '1 day');
assert.equal(waitWords({ kind: 'days', days: 1 }).sticker, 'Worth the 1-day wait');
// A years-long capsule.
assert.equal(waitWords({ kind: 'days', days: 1204 }).big, '1,204 days');
assert.equal(waitWords({ kind: 'days', days: 1204 }).sticker, 'Worth the 1,204-day wait');
assert.deepEqual(waitWords({ kind: 'overnight' }), {
  lead: 'We waited', big: 'all night', tail: 'to see these',
  line1: 'We waited all night', line2: 'to see these.', sticker: 'Worth the all-night wait',
});
assert.deepEqual(waitWords({ kind: 'short' }), {
  lead: null, big: 'Fresh out', tail: 'of the capsule',
  line1: 'Fresh out', line2: 'of the capsule.', sticker: 'Fresh out of the capsule',
});
// "Locked away" sounded like a kidnapping: never on a card.
for (const w of [days(30), overnight, short] as Parameters<typeof waitWords>[0][]) {
  assert.ok(!/lock/i.test(Object.values(waitWords(w)).join(' ')));
}

const now = Date.parse(at(2026, 12, 24, 12));
// Opened this year.
assert.equal(openedLabel({ unlocked_at: at(2026, 8, 14, 12) }, now), 'Aug 14');
// Last year's trip.
assert.equal(openedLabel({ unlock_at: at(2025, 8, 14, 12) }, now), 'Aug 14, 2025');
// Proximity never shows its placeholder date.
assert.equal(openedLabel(proximity, now), null);

// The design's example.
assert.deepEqual(detailColumns({ title: 'Lake', photos: 148, people: 6, opened: 'Aug 14' }), [
  { value: '148', label: 'photos' }, { value: '6', label: 'people' }, { value: 'Aug 14', label: 'opened' },
]);
// A solo capsule with one photo and no known date.
assert.deepEqual(detailColumns({ title: 'Me', photos: 1, people: 1, opened: null }), [
  { value: '1', label: 'photo' }, { value: '1', label: 'person' },
]);
assert.equal(printLine({ title: 'Lake', photos: 148, people: 6, opened: null }), '148 photos, 6 people');
assert.equal(printLine({ title: 'Me', photos: 1, people: 1, opened: null }), '1 photo, 1 person');
// A wedding's worth.
assert.equal(printLine({ title: 'W', photos: 1500, people: 80, opened: null }), '1,500 photos, 80 people');

const photo = (id: string, uploaderId: string): StoryPhoto =>
  ({ id, uploaderId, url: '', cacheKey: '', thumbUrl: '', thumbCacheKey: '' });
const feed = [photo('a', 'sam'), photo('b', 'me'), photo('c', 'priya'), photo('d', 'me'), photo('e', 'sam')];
// Mine first, then the newest of everyone else's, four at most.
assert.deepEqual(defaultPicks(feed, 'me'), ['b', 'd', 'a', 'c']);
assert.deepEqual(defaultPicks([], 'me'), []);

// No photos, no entry point; one photo, no "Several" tab.
assert.deepEqual(formatsFor(0), []);
assert.deepEqual(formatsFor(1), ['one', 'sticker']);
assert.deepEqual(formatsFor(2), ['one', 'several', 'sticker']);

const names: Record<string, string> = { sam: 'Sam Lee', priya: 'Priya', jo: 'Jo', blank: '  ' };
const remind = (...by: string[]) => reminderFor(by.map((u, i) => photo(`${i}`, u)), 'me', id => names[id] ?? null);
// All mine: nothing to say.
assert.equal(remind('me', 'me'), null);
assert.equal(remind('sam'), "Sam took this one. Make sure they're cool with you sharing it.");
assert.equal(remind('me', 'sam'), "Sam took one of these. Make sure they're cool with you sharing it.");
assert.equal(remind('sam', 'me', 'sam'), "Sam took some of these. Make sure they're cool with you sharing them.");
assert.equal(remind('sam', 'priya'), "Sam and Priya took some of these. Make sure they're cool with you sharing them.");
assert.equal(remind('sam', 'priya', 'jo'),
  "Sam, Priya and others took some of these. Make sure they're cool with you sharing them.");
// A deleted account or an empty display name.
assert.equal(remind('gone'), "Someone else took this one. Make sure they're cool with you sharing it.");
assert.equal(remind('blank', 'blank'), "Someone else took some of these. Make sure they're cool with you sharing them.");

const person = { label: 'Life of the party', target_type: 'person' as const };
const media = { label: 'Best shot', target_type: 'media' as const };
const won = (user: string | null, mediaId: string | null = null) => ({ target_user_id: user, target_media_id: mediaId });
const mine = [{ id: 'v', uploaderId: 'me', isVideo: true }, { id: 'p', uploaderId: 'me', isVideo: false },
  { id: 's', uploaderId: 'sam', isVideo: false }];
// A tie still counts as winning.
assert.deepEqual(myAward(person, [won('sam'), won('me')], mine, 'me'),
  { label: 'Life of the party', lead: 'My friends voted me', photoId: null });
assert.equal(myAward(person, [won('sam')], mine, 'me'), null);
// My photo tied with Sam's: the card uses mine.
assert.deepEqual(myAward(media, [won(null, 's'), won(null, 'p')], mine, 'me'),
  { label: 'Best shot', lead: 'My friends voted my photo', photoId: 'p' });
assert.equal(myAward(media, [won(null, 's')], mine, 'me'), null);
// A winning video can't be a card picture.
assert.equal(myAward(media, [won(null, 'v')], mine, 'me'), null);
// Signed out.
assert.equal(myAward(person, [won('me')], mine, undefined), null);

// The big line on the design's card keeps its full size.
assert.equal(fitSize('30 days', 80, 334, 40), 80);
// A long title shrinks, in half points, and stops at the floor.
const long = fitSize('Our unforgettable summer at the lake', 32, 300, 12);
assert.ok(long < 32 && long >= 12 && long * 2 === Math.floor(long * 2));
assert.equal(fitSize('W'.repeat(80), 32, 300, 14), 14);
// Emoji and CJK titles take more room than Latin ones.
assert.ok(fitSize('🎉'.repeat(12), 32, 300, 10) < fitSize('a'.repeat(12), 32, 300, 10));

console.log('storyShare: all assertions passed');
