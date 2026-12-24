import assert from 'node:assert/strict';
import { addedLine, canModerate, earlyLookBanner, isEarlyLook } from './earlyLook';

const group = { created_by: 'me', owner_early_look: true };
const week = { from_schedule: true, status: 'active', owner_id: 'me', group };

// The dorm's owner, looking at this week before it opens.
assert.equal(isEarlyLook(week, 'me'), true);
assert.equal(canModerate(week, 'me'), true);
// After it opens there is nothing early, but a photo can still be taken down.
assert.equal(isEarlyLook({ ...week, status: 'unlocked' }, 'me'), false);
assert.equal(canModerate({ ...week, status: 'unlocked' }, 'me'), true);

// Every one of these sees exactly what they saw before.
for (const [who, capsule, user] of [
  ['a member', week, 'them'],
  ['a capsule made by hand in the group', { ...week, from_schedule: false }, 'me'],
  ['a normal capsule', { status: 'active', owner_id: 'me' }, 'me'],
  ['an owner without early look', { ...week, group: { ...group, owner_early_look: false } }, 'me'],
  ['a capsule owner who did not make the group', { ...week, group: { ...group, created_by: 'them' } }, 'me'],
  ['the group creator who does not own the capsule', { ...week, owner_id: 'them' }, 'me'],
  ['someone who cannot read the group', { ...week, group: null }, 'me'],
  ['nobody signed in', { ...week, owner_id: '', group: { ...group, created_by: '' } }, ''],
] as const) {
  assert.equal(isEarlyLook(capsule, user), false, who);
  assert.equal(canModerate(capsule, user), false, who);
}
assert.equal(isEarlyLook(null, 'me'), false);

// Local time, so these hold in any zone. Thursday noon, opening Sunday at 8 PM.
const now = new Date(2026, 11, 24, 12, 0).getTime();
assert.equal(earlyLookBanner(new Date(2026, 11, 27, 20, 0).toISOString(), now), 'Only you can see these before Sunday');
// More than 6 days out, a weekday alone would mislead.
assert.equal(earlyLookBanner(new Date(2026, 11, 31, 20, 0).toISOString(), now), 'Only you can see these');
// Due, but the status has not flipped yet.
assert.equal(earlyLookBanner(new Date(2026, 11, 24, 11, 0).toISOString(), now), 'Only you can see these');

assert.equal(addedLine(new Date(2026, 11, 22, 23, 42).toISOString(), now), 'Added Tuesday at 11:42 PM');
assert.equal(addedLine(new Date(2026, 11, 24, 0, 5).toISOString(), now), 'Added Thursday at 12:05 AM');
// Weeks old: the date, not a weekday.
assert.equal(addedLine(new Date(2026, 11, 3, 9, 0).toISOString(), now), 'Added Dec 3 at 9:00 AM');

console.log('earlyLook: all assertions passed');
