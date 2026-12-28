import assert from 'node:assert/strict';
import {
  buttonLabel, capsuleSub, discardSubtitle, newCapsuleSub, noCapsuleExists, opensLabel,
  pickerOrder, pillLines, refusalLabel, skipLabel, type Destination, type DestinationState,
} from './previewDestination';

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).toISOString();
const now = Date.parse(at(2026, 12, 22));
const cap = (over: Partial<Destination> = {}): Destination => ({
  id: 'a', title: 'Lake Weekend', status: 'active', owner_id: 'u', cover_key: null,
  unlock_at: at(2026, 12, 29), unlock_mode: 'time', owner: null, ...over,
});
const state = (over: Partial<DestinationState> = {}): DestinationState => ({
  load: 'ready', capsules: [cap()], selected: new Set(['a']), itemCount: 1, kind: 'photo', ...over,
});

// Dates in the coming months have no year.
assert.equal(opensLabel(cap(), now), 'Opens Dec 29');
assert.equal(opensLabel(cap({ unlock_at: at(2027, 1, 4) }), now), 'Opens Jan 4, 2027');
// A proximity unlock_at is a placeholder and never shown.
assert.equal(opensLabel(cap({ unlock_mode: 'proximity' }), now), 'Opens when you’re together');
// 'both' shows its date until it passes, then only waits for people.
assert.equal(opensLabel(cap({ unlock_mode: 'both' }), now), 'Opens Dec 29');
assert.equal(opensLabel(cap({ unlock_mode: 'both', unlock_at: at(2026, 12, 1) }), now), 'Opens when you’re together');
// Due but the cron hasn't run yet.
assert.equal(opensLabel(cap({ unlock_at: at(2026, 12, 1) }), now), 'Opening…');

// The count is left out while unknown and when the capsule is empty.
assert.equal(capsuleSub(cap(), 12, now), 'Opens Dec 29 · 12 inside');
assert.equal(capsuleSub(cap(), 1, now), 'Opens Dec 29 · 1 inside');
assert.equal(capsuleSub(cap(), 0, now), 'Opens Dec 29');
assert.equal(capsuleSub(cap(), undefined, now), 'Opens Dec 29');

// Arriving from a capsule puts it first; the rest open soonest first, undated last.
const list = [
  cap({ id: 'late', unlock_at: at(2027, 3, 1) }),
  cap({ id: 'together', unlock_mode: 'proximity', unlock_at: at(2020, 1, 1) }),
  cap({ id: 'soon', unlock_at: at(2026, 12, 25) }),
  cap({ id: 'target', unlock_at: at(2027, 6, 1) }),
];
assert.deepEqual(pickerOrder(list, new Set(['target']), now).map(c => c.id), ['target', 'soon', 'late', 'together']);

// One chosen.
assert.deepEqual(pillLines(state(), { a: 12 }, now), { title: 'Lake Weekend', sub: 'Opens Dec 29 · 12 inside' });
assert.equal(buttonLabel(state()), 'Add to Lake Weekend');
// Several chosen: named after the first in the list.
const two = state({ capsules: [cap(), cap({ id: 'b', title: 'Ski Trip' })], selected: new Set(['b', 'a']) });
assert.deepEqual(pillLines(two, {}, now), { title: '2 capsules', sub: 'Lake Weekend + 1 more' });
assert.equal(buttonLabel(two), 'Add to 2 capsules');
// None chosen but some exist.
const none = state({ selected: new Set() });
assert.deepEqual(pillLines(none, {}, now), { title: 'Choose a capsule', sub: 'Where should this go?' });
assert.equal(pillLines({ ...none, itemCount: 3 }, {}, now).sub, 'Where should these go?');
assert.equal(buttonLabel(none), 'Choose a capsule');
// No capsule at all.
const empty = state({ capsules: [], selected: new Set() });
assert.equal(noCapsuleExists(empty), true);
assert.deepEqual(pillLines(empty, {}, now), { title: 'No capsule yet', sub: 'Make one for this photo' });
assert.equal(pillLines({ ...empty, kind: 'video' }, {}, now).sub, 'Make one for this video');
assert.equal(pillLines({ ...empty, itemCount: 4 }, {}, now).sub, 'Make one for these 4 memories');
assert.equal(buttonLabel(empty), 'Create a capsule');
// A target that isn't in the active list is still selected, never a blank name.
const unlisted = state({ capsules: [], selected: new Set(['gone']) });
assert.equal(noCapsuleExists(unlisted), false);
assert.deepEqual(pillLines(unlisted, {}, now), { title: '1 capsule', sub: '' });
assert.equal(buttonLabel(unlisted), 'Add to 1 capsule');
// A failed load is not "no capsules".
const failed = state({ load: 'error', capsules: [], selected: new Set() });
assert.equal(noCapsuleExists(failed), false);
assert.deepEqual(pillLines(failed, {}, now), { title: 'Couldn’t load capsules', sub: 'Tap to try again' });
assert.equal(buttonLabel(failed), 'Try again');

assert.equal(newCapsuleSub(1, 'video'), 'Your video goes in once it’s made');
assert.equal(newCapsuleSub(3, 'photo'), 'Your memories go in once it’s made');
assert.equal(discardSubtitle(1, 'video'), 'This video won’t be saved to any capsule.');
assert.equal(discardSubtitle(4, 'photo'), 'These 4 memories won’t be saved to any capsule.');
assert.equal(skipLabel(1), 'Skip this clip');
assert.equal(skipLabel(3), 'Skip these 3 clips');

// The server refuses uploads before the start date, the owner's included.
const future = cap({ contribution_start_at: at(2026, 12, 29) });
assert.equal(refusalLabel(future, 'u', now), 'Photos from Dec 29');
assert.equal(refusalLabel(future, 'guest', now), 'Photos from Dec 29');
assert.equal(refusalLabel(cap({ contribution_start_at: at(2026, 12, 1) }), 'guest', now), null);
// Past the lock date: everyone but the owner. No user id counts as not the owner.
const shut = cap({ contribution_lock_at: at(2026, 12, 1) });
assert.equal(refusalLabel(shut, 'guest', now), 'Closed to new photos');
assert.equal(refusalLabel(shut, undefined, now), 'Closed to new photos');
assert.equal(refusalLabel(shut, 'u', now), null);
assert.equal(refusalLabel(cap({ contribution_lock_at: at(2026, 12, 29) }), 'guest', now), null);
assert.equal(refusalLabel(cap(), 'guest', now), null);
// "Add photos" on an opened capsule.
assert.equal(opensLabel(cap({ status: 'unlocked', unlock_at: at(2026, 12, 1) }), now), 'Already open');
// A capsule that refuses sorts last, however soon it opens.
assert.deepEqual(
  pickerOrder([cap({ id: 'no', unlock_at: at(2026, 12, 23), refusal: 'Closed to new photos' }), ...list], new Set(), now).map(c => c.id),
  ['soon', 'late', 'target', 'together', 'no'],
);
// Offline with the capsule in hand: the button still adds to it.
const offline = state({ load: 'error', capsules: [], selected: new Set(['a']) });
assert.equal(buttonLabel(offline), 'Add to 1 capsule');
assert.deepEqual(pillLines(offline, {}, now), { title: 'Couldn’t load capsules', sub: 'Tap to try again' });

console.log('previewDestination: all assertions passed');
