import assert from 'node:assert/strict';
import { personColor } from './personColor';

const palette = ['#7B3FE4', '#30D158', '#5AC8FA', '#FF9F0A', '#FF375F', '#5E5CE6'];

// The same person keeps their colour between screens and launches.
assert.equal(personColor('user-1'), personColor('user-1'));
// Any id, including an empty one or a long uuid that overflows the hash, lands in the palette.
for (const id of ['', 'a', 'Maya Chen', 'facade01-0000-4000-8000-000000000001', 'z'.repeat(200)]) {
  assert.ok(palette.includes(personColor(id)), id);
}

console.log('personColor: all assertions passed');
