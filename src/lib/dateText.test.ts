import assert from 'node:assert/strict';
import { dayAndTimeText, dayText, durationText, shortDayText, timeText } from './dateText';

const now = new Date(2027, 11, 20, 12);
const opening = new Date(2027, 11, 27, 9);

// A capsule opening next week, this year: no year shown.
assert.equal(dayText(opening, now), 'Mon, Dec 27');
assert.equal(shortDayText(opening, now.getTime()), 'Dec 27');
// The server sends ISO strings.
assert.equal(dayText(opening.toISOString(), now), 'Mon, Dec 27');
// A time capsule set for a later year says which.
assert.equal(dayText(new Date(2028, 11, 27), now), 'Wed, Dec 27, 2028');
assert.equal(shortDayText(new Date(2026, 0, 5), now), 'Jan 5, 2026');
// Morning, midnight and noon openings.
assert.equal(timeText(opening), '9:00 AM');
assert.equal(timeText(new Date(2027, 0, 1, 0, 5)), '12:05 AM');
assert.equal(timeText(new Date(2027, 0, 1, 12)), '12:00 PM');
// A date and its time are joined by "at".
assert.equal(dayAndTimeText(opening, now), 'Mon, Dec 27 at 9:00 AM');
assert.equal(dayAndTimeText(new Date(2028, 11, 27, 9), now), 'Wed, Dec 27, 2028 at 9:00 AM');
// Voting windows: whole days read as days, odd ones stay in hours.
assert.equal(durationText(1), '1 hour');
assert.equal(durationText(24), '1 day');
assert.equal(durationText(36), '36 hours');
assert.equal(durationText(48), '2 days');

console.log('dateText: all assertions passed');
