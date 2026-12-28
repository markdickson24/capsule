import assert from 'node:assert/strict';
import { dayKey, defaultUnlockTonight } from './calendarRange';

// The month grid marks a day chosen at any time of it, and no other.
assert.equal(dayKey(new Date(2026, 10, 8, 0, 0)), dayKey(new Date(2026, 10, 8, 23, 59)));
assert.notEqual(dayKey(new Date(2026, 10, 8)), dayKey(new Date(2026, 11, 8)));

// Create screen at 8:10pm Nov 4 → unlock defaults to Nov 4, 11:59pm (today, still in the future).
assert.deepEqual(defaultUnlockTonight(new Date(2026, 10, 4, 20, 10)), new Date(2026, 10, 4, 23, 59));
// Morning → same day.
assert.deepEqual(defaultUnlockTonight(new Date(2026, 10, 4, 7, 0)), new Date(2026, 10, 4, 23, 59));
// 11:30pm → less than an hour left, roll to tomorrow night.
assert.deepEqual(defaultUnlockTonight(new Date(2026, 10, 4, 23, 30)), new Date(2026, 10, 5, 23, 59));
// Month rollover at 11:45pm Nov 30.
assert.deepEqual(defaultUnlockTonight(new Date(2026, 10, 30, 23, 45)), new Date(2026, 11, 1, 23, 59));

console.log('calendarRange: all assertions passed');
