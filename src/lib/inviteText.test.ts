// Run with: npx tsx src/lib/inviteText.test.ts
import assert from 'node:assert/strict';
import { inviteText, joinUrl } from './inviteText';

// The link the join page and the QR code use.
assert.equal(joinUrl('abc'), 'https://getcapsuleapp.com/join/abc');
// Still locked: the friend is asked to add photos.
assert.equal(
  inviteText('Lake', 'abc', false),
  'Join my capsule "Lake" and add your photos before it opens: https://getcapsuleapp.com/join/abc',
);
// Already opened: there is nothing left to add before, only to see.
assert.equal(
  inviteText('Lake', 'abc', true),
  'Join my capsule "Lake" to see the photos: https://getcapsuleapp.com/join/abc',
);

console.log('inviteText: all assertions passed');
