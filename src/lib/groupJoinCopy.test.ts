import assert from 'node:assert/strict';
import { opensTitle, peopleLine, joinRows, GROUP_LOOKUP_ERRORS } from './groupJoinCopy';
import { LOOKUP_ERRORS } from './joinPreview';

const zone = 'America/New_York';
const now = Date.parse('2026-12-24T12:00:00Z');

// One person so far, and a full hall.
assert.equal(peopleLine(1), '1 person is in');
assert.equal(peopleLine(142), '142 people are in');

// Sunday night in the device's zone, though it is already Monday in UTC.
assert.equal(opensTitle('2026-12-28T01:00:00Z', now, zone), 'Everything opens Sunday at 8 PM');
// More than 6 days off: a bare weekday would read as the wrong week.
assert.equal(opensTitle('2027-01-04T01:30:00Z', now, zone), 'Everything opens Sunday, Jan 3 at 8:30 PM');
// A year away says which year.
assert.equal(opensTitle('2027-12-20T17:00:00Z', now, zone), 'Everything opens Monday, Dec 20, 2027 at 12 PM');

const base = { recurrence: 'weekly' as const, opensAt: '2026-12-28T01:00:00Z', hasLast: true };
// A running weekly group with a capsule already opened.
assert.deepEqual(joinRows(base, now, zone).map(r => [r.title, r.sub]), [
  ['Add photos all week', 'Anything counts.'],
  ['Everything opens Sunday at 8 PM', 'Until then they stay locked.'],
  ['Last week’s photos are yours too', 'So there’s something to look at right now.'],
]);
// A brand-new group with nothing scheduled shows only how to add.
assert.equal(joinRows({ recurrence: 'manual', opensAt: null, hasLast: false }, now, zone).length, 1);
// Each rhythm names its own span.
for (const [recurrence, add, last] of [
  ['monthly', 'Add photos all month', 'Last month’s photos are yours too'],
  ['yearly', 'Add photos all year', 'Last year’s photos are yours too'],
  ['manual', 'Add photos together', 'The last capsule is yours too'],
] as const) {
  const rows = joinRows({ recurrence, opensAt: null, hasLast: true }, now, zone);
  assert.deepEqual([rows[0].title, rows[1].title], [add, last]);
}

// A lookup that never reached the server says the same for a group as for a capsule.
assert.equal(GROUP_LOOKUP_ERRORS.connection?.title, 'Couldn’t load this invite');
assert.equal(GROUP_LOOKUP_ERRORS.connection, LOOKUP_ERRORS.connection);

console.log('groupJoinCopy: all assertions passed');
