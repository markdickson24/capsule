// Run with: npx tsx src/lib/groupInvite.test.ts
import assert from 'node:assert/strict';
import { groupInviteUrl, parseScannedCode } from './groupInvite';

const id = '3f2b8c1a-9d4e-4a6b-8c2f-1a2b3c4d5e6f';
const capsule = { kind: 'capsule', id };
const group = { kind: 'group', code: 'owen-hall' };

assert.equal(groupInviteUrl('owen-hall'), 'https://getcapsuleapp.com/g/owen-hall');
assert.deepEqual(parseScannedCode(groupInviteUrl('owen-hall')), group);
// Capsule codes already printed or shared keep working.
assert.deepEqual(parseScannedCode(`https://getcapsuleapp.com/join/${id}`), capsule);
assert.deepEqual(parseScannedCode(`capsule://join/${id}`), capsule);
assert.deepEqual(parseScannedCode(`HTTPS://GetCapsuleApp.com/join/${id}/`), capsule);
assert.deepEqual(parseScannedCode('capsule://group/Owen-Hall'), group);
assert.deepEqual(parseScannedCode('https://getcapsuleapp.com/g/OWEN-HALL/'), group);

// The whole string must be ours: a link hidden inside another one is nothing.
for (const bad of [
  '', 'hello', 'https://evil.com/?x=https://getcapsuleapp.com/g/abc', `https://evil.com/capsule://join/${id}`,
  'https://getcapsuleapp.com.evil.com/g/abc', 'http://getcapsuleapp.com/g/abc', 'https://getcapsuleapp.com/g/ab',
  'https://getcapsuleapp.com/g/a_b', 'https://getcapsuleapp.com/g/abc?x=1', 'https://getcapsuleapp.com/g/abc\nx',
  `https://getcapsuleapp.com/join/${id}/x`, 'capsule://g/abc', 'https://getcapsuleapp.com/group/abc',
]) {
  assert.equal(parseScannedCode(bad), null, bad);
}

console.log('groupInvite: all assertions passed');
