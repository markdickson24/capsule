// Run with: npx tsx src/lib/friendsList.test.ts
import assert from 'node:assert/strict';
import { filterFriends, sharedLabel, sortFriends } from './friendsList';

const friends = [
  { id: 'eli', display_name: 'Eli Turner' },
  { id: 'maya', display_name: 'Maya Chen' },
  { id: 'ava', display_name: 'ava brooks' },
  { id: 'theo', display_name: 'Theo Park' },
];
const ids = (list: { id: string }[]) => list.map(f => f.id);

// An empty search box, or one holding only spaces, shows everyone.
assert.deepEqual(ids(filterFriends(friends, '')), ['eli', 'maya', 'ava', 'theo']);
assert.deepEqual(ids(filterFriends(friends, '   ')), ['eli', 'maya', 'ava', 'theo']);
// Phone keyboards capitalize and autocomplete leaves a trailing space.
assert.deepEqual(ids(filterFriends(friends, '  MAY ')), ['maya']);
// Surname search matches mid-name.
assert.deepEqual(ids(filterFriends(friends, 'brooks')), ['ava']);
// A name nobody has.
assert.deepEqual(filterFriends(friends, 'zzz'), []);

// Most shared capsules first; ties and friends with nothing shared go by name,
// ignoring case.
const shared = { maya: { count: 9 }, theo: { count: 1 }, eli: { count: 1 } };
assert.deepEqual(ids(sortFriends(friends, shared)), ['maya', 'eli', 'theo', 'ava']);
// Before counts arrive (or if they fail), the list is alphabetical.
assert.deepEqual(ids(sortFriends(friends, null)), ['ava', 'eli', 'maya', 'theo']);
// Sorting never reorders the fetched array in place.
assert.deepEqual(ids(friends), ['eli', 'maya', 'ava', 'theo']);

// Row subtitle, including the singular and the never-shared cases.
assert.equal(sharedLabel(9), '9 capsules together');
assert.equal(sharedLabel(1), '1 capsule together');
assert.equal(sharedLabel(0), 'No capsules together yet');

console.log('friendsList: all assertions passed');
