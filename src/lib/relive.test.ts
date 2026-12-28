import assert from 'node:assert/strict';
import {
  countLabel, daySpan, endLine, endPrints, endTitle, memoriesLabel, momentLabel, momentOf, NEW_RELIVE, nextPage,
  pageAfterChange, parseRelive, playbackOrder, prevPage, reachedPage, reliveAction, resumeIndex, TITLE,
  type Playable, type ReliveState,
} from './relive';

// Built from local parts, so the expected text holds in any timezone.
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const item = (id: string, uploaded_at: string, uploader_id = 'u1'): Playable => ({ id, uploader_id, uploaded_at, mediaType: 'photo' });

// The grid hands over newest first; playback runs oldest first.
const grid = [item('c', at(2026, 7, 19)), item('a', at(2026, 7, 17)), item('b', at(2026, 7, 18))];
assert.deepEqual(playbackOrder(grid).map(i => i.id), ['a', 'b', 'c']);
// The screen's own list is left as it was.
assert.deepEqual(grid.map(i => i.id), ['c', 'a', 'b']);
// A burst uploaded in the same instant plays in the same order however it arrives.
const tie = at(2026, 7, 17);
assert.deepEqual(playbackOrder([item('y', tie), item('x', tie)]).map(i => i.id), ['x', 'y']);
assert.deepEqual(playbackOrder([item('x', tie), item('y', tie)]).map(i => i.id), ['x', 'y']);
// Compared as times, not text: the same clock written with another offset.
assert.deepEqual(
  playbackOrder([item('late', '2026-07-17T11:00:00+00:00'), item('early', '2026-07-17T12:00:00+02:00')]).map(i => i.id),
  ['early', 'late'],
);
// With no capture date yet, the upload time is the moment.
assert.equal(momentOf(grid[0]), grid[0].uploaded_at);

// Uploaded last but taken first: the photo from Friday added on Monday plays first,
// and one with no date keeps its upload time.
const monday: Playable = { ...item('late', '2026-07-20T09:00:00Z'), taken_at: '2026-07-17T09:00:00Z' };
const saturday: Playable = { ...item('sat', '2026-07-18T09:00:00Z'), taken_at: null };
assert.deepEqual(playbackOrder([saturday, monday]).map(i => i.id), ['late', 'sat']);
assert.equal(momentOf(monday), '2026-07-17T09:00:00Z');
assert.equal(momentOf(saturday), saturday.uploaded_at);
assert.equal(momentOf({ ...saturday, taken_at: 'nonsense' }), saturday.uploaded_at);

// Tapping forward stops at the end page, back stops at the title page.
assert.equal(nextPage(TITLE, 3), 0);
assert.equal(nextPage(2, 3), 3);
assert.equal(nextPage(3, 3), 3);
assert.equal(prevPage(0), TITLE);
assert.equal(prevPage(TITLE), TITLE);

// First open: nothing stored.
assert.deepEqual(parseRelive(null), NEW_RELIVE);
// A saved place and a finished watch both come back.
const saved: ReliveState = { at: { id: 'b', index: 1 }, watched: false };
assert.deepEqual(parseRelive(JSON.stringify(saved)), saved);
assert.deepEqual(parseRelive('{"at":null,"watched":true}'), { at: null, watched: true });
// A damaged or foreign value starts over instead of crashing.
for (const bad of [
  '', 'nope', 'null', '5', '[]', '{}', '{"watched":"yes","at":null}', '{"watched":false}',
  '{"watched":false,"at":{"id":1,"index":0}}', '{"watched":false,"at":{"id":"a","index":-1}}',
  '{"watched":false,"at":{"id":"a","index":1.5}}', '{"watched":false,"at":"a"}',
]) assert.deepEqual(parseRelive(bad), NEW_RELIVE, bad);

const list = playbackOrder(grid);
// Sitting on the title page saves nothing.
assert.equal(reachedPage(NEW_RELIVE, TITLE, list), NEW_RELIVE);
// Each item page is remembered by id and place.
assert.deepEqual(reachedPage(NEW_RELIVE, 1, list), saved);
// Showing the same page again needs no write.
assert.equal(reachedPage(saved, 1, list), saved);
// The end page is what counts as watched.
const watched = reachedPage(saved, 3, list);
assert.deepEqual(watched, { at: null, watched: true });
// Replay, stopped early or run to the end, never undoes it.
assert.equal(reachedPage(watched, 0, list), watched);
assert.equal(reachedPage(watched, 3, list), watched);
// Everything removed while open: that is not having watched it.
assert.equal(reachedPage(saved, 0, []), saved);

// Never started: nowhere to resume.
assert.equal(resumeIndex(NEW_RELIVE, list), null);
// An older photo arrived since, so the saved one moved along.
assert.equal(resumeIndex(saved, [item('0', at(2026, 7, 16)), ...list]), 2);
// The saved photo was deleted: the same place, which now holds the next one.
assert.equal(resumeIndex(saved, [list[0], list[2]]), 1);
// The saved photo was the last one and is gone.
assert.equal(resumeIndex({ at: { id: 'c', index: 2 }, watched: false }, list.slice(0, 2)), 1);
assert.equal(resumeIndex(saved, []), null);

// Newly opened capsule.
assert.deepEqual(reliveAction(NEW_RELIVE, list), { kind: 'relive', label: 'Relive it', disabled: false, icon: 'play' });
// Stopped partway.
assert.deepEqual(reliveAction(saved, list), { kind: 'relive', label: 'Keep going', detail: '2 of 3', disabled: false, icon: 'play' });
// Watched, or nothing to play: the button goes back to its normal job.
assert.equal(reliveAction(watched, list), null);
assert.equal(reliveAction(NEW_RELIVE, []), null);

// The title page stays put when the list refreshes.
assert.equal(pageAfterChange(TITLE, null, list), TITLE);
// Following the photo on screen to its new place.
assert.equal(pageAfterChange(0, 'b', list), 1);
// The photo on screen was deleted: the one that took its place.
assert.equal(pageAfterChange(1, 'gone', list), 1);
// It was the last one.
assert.equal(pageAfterChange(3, 'gone', list), 2);
// The end page stays the end page, whether the list grew or shrank.
assert.equal(pageAfterChange(2, null, list), 3);
assert.equal(pageAfterChange(5, null, list), 3);
// The last thing was removed: nothing left to show.
assert.equal(pageAfterChange(0, 'a', []), null);
assert.equal(pageAfterChange(TITLE, null, []), null);

// A weekend: the weekday is enough. 17 July 2026 is a Friday.
const weekend = [item('a', at(2026, 7, 17, 22, 47)), item('b', at(2026, 7, 19, 9, 5))];
assert.equal(momentLabel(weekend[0].uploaded_at, weekend), 'Friday, 10:47 PM');
assert.equal(momentLabel(weekend[1].uploaded_at, weekend), 'Sunday, 9:05 AM');
// Midnight and noon read as 12.
assert.equal(momentLabel(at(2026, 7, 17, 0, 0), weekend), 'Friday, 12:00 AM');
assert.equal(momentLabel(at(2026, 7, 17, 12, 0), weekend), 'Friday, 12:00 PM');
// Six calendar days apart still has no repeated weekday, even late to early.
const week = [item('a', at(2026, 7, 17, 0, 5)), item('b', at(2026, 7, 23, 23, 55))];
assert.equal(momentLabel(week[0].uploaded_at, week), 'Friday, 12:05 AM');
// Seven days apart would show two Fridays, so the date is used, newest first or not.
const longer = [item('b', at(2026, 7, 24, 8, 0)), item('a', at(2026, 7, 17, 22, 47))];
assert.equal(momentLabel(longer[1].uploaded_at, longer), 'Jul 17, 10:47 PM');
// A missing date shows nothing rather than "NaN".
assert.equal(momentLabel('', weekend), '');

const now = new Date(2026, 11, 26, 12, 0).getTime();
// One day shows once.
assert.equal(daySpan([item('a', at(2026, 7, 17, 9)), item('b', at(2026, 7, 17, 23))], now), 'Jul 17');
// Within a month, and in either order.
assert.equal(daySpan(weekend, now), 'Jul 17 to 19');
assert.equal(daySpan([...weekend].reverse(), now), 'Jul 17 to 19');
// Across months.
assert.equal(daySpan([item('a', at(2026, 7, 30)), item('b', at(2026, 8, 2))], now), 'Jul 30 to Aug 2');
// An older capsule says which year, once when it is only one.
assert.equal(daySpan([item('a', at(2025, 7, 17))], now), 'Jul 17, 2025');
assert.equal(daySpan([item('a', at(2025, 7, 17)), item('b', at(2025, 7, 19))], now), 'Jul 17 to 19, 2025');
assert.equal(daySpan([item('a', at(2025, 7, 30)), item('b', at(2025, 8, 2))], now), 'Jul 30 to Aug 2, 2025');
// Over New Year both years show.
assert.equal(daySpan([item('b', at(2026, 1, 2)), item('a', at(2025, 12, 30))], now), 'Dec 30, 2025 to Jan 2, 2026');
// The same month a year apart is not one short span.
assert.equal(daySpan([item('a', at(2025, 7, 17)), item('b', at(2026, 7, 19))], now), 'Jul 17, 2025 to Jul 19, 2026');
assert.equal(daySpan([], now), '');

// The count is one-based, and a big capsule gets commas.
assert.equal(countLabel(40, 148), '41 of 148');
assert.equal(countLabel(1040, 1482), '1,041 of 1,482');
assert.equal(memoriesLabel(1), '1 memory');
assert.equal(memoriesLabel(148), '148 memories');
assert.equal(memoriesLabel(1482), '1,482 memories');
assert.equal(endTitle(1), 'That’s the only one');
assert.equal(endTitle(148), 'That’s all 148');
assert.equal(endTitle(1482), 'That’s all 1,482');

// People are counted once however many they took.
assert.equal(endLine([item('a', tie), item('b', tie)], 'Lake weekend'), 'From 1 person at Lake weekend');
assert.equal(endLine([item('a', tie), item('b', tie, 'u2'), item('c', tie)], 'Lake weekend'), 'From 2 people at Lake weekend');

// A small capsule shows everything it has.
assert.deepEqual(endPrints([1, 2, 3, 4]), [1, 2, 3, 4]);
assert.deepEqual(endPrints([]), []);
// A larger one is sampled from start to finish.
assert.deepEqual(endPrints([0, 1, 2, 3, 4]), [0, 1, 3, 4]);
assert.deepEqual(endPrints(Array.from({ length: 148 }, (_, i) => i)), [0, 49, 98, 147]);

console.log('relive: all assertions passed');
