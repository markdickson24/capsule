import assert from 'node:assert/strict';
import { sampleCountdown, sampleOpensAt, sampleOpensDay, sampleOpensLine } from './entrySample';

// A zone with daylight saving, whatever machine runs this.
process.env.TZ = 'America/New_York';

const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min);
const opens = (now: Date) => {
  const d = sampleOpensAt(now);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];
};

// The design's example: Tuesday morning, opens Sunday.
const example = at(2026, 12, 22, 9, 41);
assert.deepEqual(opens(example), [2026, 12, 27, 9, 0]);
assert.deepEqual(sampleCountdown(example), { days: '04', hrs: '23', min: '19' });
assert.equal(sampleOpensLine(example), 'Opens Sun, Dec 27 at 9:00 AM for all 7 people');
assert.equal(sampleOpensDay(example), 'Sunday');

// One minute before 9:00, the fourth day's 9:00 is still more than four days away.
assert.deepEqual(opens(at(2026, 12, 22, 8, 59)), [2026, 12, 26, 9, 0]);
assert.deepEqual(sampleCountdown(at(2026, 12, 22, 8, 59)), { days: '04', hrs: '00', min: '01' });
// Exactly four days is not "more than", so it moves on a day.
assert.deepEqual(opens(at(2026, 12, 22, 9, 0)), [2026, 12, 27, 9, 0]);
// One minute after.
assert.deepEqual(opens(at(2026, 12, 22, 9, 1)), [2026, 12, 27, 9, 0]);

// Seconds left over are dropped, not rounded up.
assert.equal(sampleCountdown(new Date(2026, 11, 22, 9, 41, 30)).min, '18');

// Month and year rollover.
assert.deepEqual(opens(at(2027, 1, 29, 12)), [2027, 2, 3, 9, 0]);
assert.deepEqual(opens(at(2026, 12, 29, 12)), [2027, 1, 3, 9, 0]);
assert.equal(sampleOpensLine(at(2026, 12, 29, 12)), 'Opens Sun, Jan 3 at 9:00 AM for all 7 people');

// Clocks going back and forward in between: still 9:00 on the wall.
assert.deepEqual(opens(at(2026, 10, 30, 10)), [2026, 11, 4, 9, 0]);
assert.deepEqual(sampleCountdown(at(2026, 10, 30, 10)), { days: '05', hrs: '00', min: '00' });
assert.deepEqual(opens(at(2027, 3, 11, 10)), [2027, 3, 16, 9, 0]);

console.log('entrySample: all assertions passed');
