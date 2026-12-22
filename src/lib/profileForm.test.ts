import assert from 'node:assert/strict';
import { formFromRow, isProfileDirty, validateProfile, profilePayload } from './profileForm';

const row = {
  display_name: 'Jordan Reyes',
  bio: 'Blurry on purpose.',
  avatar_url: 'https://x/avatar.jpg?t=1',
  show_sealed_countdown: true,
  show_memories_timeline: false,
};
const form = formFromRow(row);

// Just opening the screen must not ask "Discard changes?".
assert.equal(isProfileDirty(row, form), false);

// A user with no bio sees an empty field, which is not a change.
assert.equal(formFromRow({ ...row, bio: null }).bio, '');
assert.equal(isProfileDirty({ ...row, bio: null }, formFromRow({ ...row, bio: null })), false);

// Whitespace that Save would trim away is not a change.
assert.equal(isProfileDirty(row, { ...form, displayName: 'Jordan Reyes ', bio: ' Blurry on purpose.' }), false);

// Each editable thing counts as a change.
assert.equal(isProfileDirty(row, { ...form, displayName: 'Jo' }), true);
assert.equal(isProfileDirty(row, { ...form, bio: '' }), true);
assert.equal(isProfileDirty(row, { ...form, avatarUri: 'file:///new.jpg' }), true);
assert.equal(isProfileDirty(row, { ...form, showSealedCountdown: false }), true);
assert.equal(isProfileDirty(row, { ...form, showMemoriesTimeline: true }), true);

// Flipping a switch and flipping it back leaves nothing to discard.
assert.equal(isProfileDirty(row, { ...form, showSealedCountdown: true }), false);

// A name of only spaces is rejected.
assert.equal(validateProfile({ ...form, displayName: '   ' }), 'Display name is required.');
assert.equal(validateProfile(form), null);

// Save trims text, stores an empty bio as null and carries both switches.
assert.deepEqual(
  profilePayload({ ...form, displayName: '  Jo  ', bio: '   ' }, 'https://x/new.jpg'),
  {
    display_name: 'Jo',
    bio: null,
    avatar_url: 'https://x/new.jpg',
    show_sealed_countdown: true,
    show_memories_timeline: false,
  },
);

console.log('profileForm: all assertions passed');
