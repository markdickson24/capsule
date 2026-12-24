import assert from 'node:assert/strict';
import { openedPush } from '../../supabase/functions/_shared/groupOpenText';

// A dorm's weekly capsule: the group name goes in the body, the title stays ours.
assert.deepEqual(openedPush({ title: 'Owen Hall — Jan 11 – 17' }, 'Owen Hall'), {
  title: '🔓 Just opened',
  body: "Owen Hall just opened: Jan 11 – 17. See what's inside.",
});

// Renamed since the capsule was made: still just the dates.
assert.equal(
  openedPush({ title: 'Owen Hall — Jan 11 – 17' }, 'Owen 3rd Floor').body,
  "Owen 3rd Floor just opened: Jan 11 – 17. See what's inside.",
);

// A group name that itself contains the separator is dropped whole.
assert.equal(
  openedPush({ title: 'Smith — Jones — March' }, 'Smith — Jones').body,
  "Smith — Jones just opened: March. See what's inside.",
);

// Retitled by the owner with no separator: use the whole title.
assert.equal(
  openedPush({ title: 'Spring formal' }, 'Owen Hall').body,
  "Owen Hall just opened: Spring formal. See what's inside.",
);

// Not from a schedule: today's push, word for word.
assert.deepEqual(openedPush({ title: 'Lake trip' }, null), {
  title: '🔓 Your capsule just opened!',
  body: '"Lake trip" is unlocked — see what\'s inside and vote on awards.',
});

console.log('groupOpenText: all assertions passed');
