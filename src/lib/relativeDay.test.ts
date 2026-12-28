import assert from 'node:assert/strict';
import { relativeDay } from './relativeDay';

process.env.TZ = 'America/New_York';

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

// The "Tomorrow" chip (noon) seen at 3 PM read "Today".
const pm = at(2026, 12, 22, 15);
assert.equal(relativeDay(at(2026, 12, 23, 12), pm), 'Tomorrow');
assert.equal(relativeDay(at(2026, 12, 25, 12), pm), 'In 3 days');
assert.equal(relativeDay(at(2026, 12, 29, 12), pm), 'In 1 week');
// In the morning too, and later the same day is still today.
const am = at(2026, 12, 22, 9);
assert.equal(relativeDay(at(2026, 12, 23, 12), am), 'Tomorrow');
assert.equal(relativeDay(at(2026, 12, 22, 23), am), 'Today');
assert.equal(relativeDay(am, am), 'Today');
// Clocks spring forward on Mar 14 2027: a 23-hour day is still a day.
assert.equal(relativeDay(at(2027, 3, 14, 12), at(2027, 3, 13, 12)), 'Tomorrow');
assert.equal(relativeDay(at(2027, 3, 16, 0, 30), at(2027, 3, 13, 23, 30)), 'In 3 days');
// Earlier today has passed.
assert.equal(relativeDay(at(2026, 12, 22, 14), pm), null);
// Longer ranges keep their wording.
assert.equal(relativeDay(at(2027, 1, 5, 12), pm), 'In 2 weeks');
assert.equal(relativeDay(at(2027, 1, 21, 12), pm), 'In 1 month');
assert.equal(relativeDay(at(2027, 3, 22, 12), pm), 'In 3 months');
assert.equal(relativeDay(at(2027, 12, 22, 12), pm), 'In 1 year');
assert.equal(relativeDay(at(2028, 12, 22, 12), pm), 'In 2 years');

console.log('relativeDay: all assertions passed');
