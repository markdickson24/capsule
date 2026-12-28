import assert from 'node:assert/strict';
import { hitSlopFor } from './uiTokens';

// A 36pt close button grows by 4 on every side.
assert.deepEqual(hitSlopFor(36), { top: 4, bottom: 4, left: 4, right: 4 });
// A wide, short text link only needs height.
assert.deepEqual(hitSlopFor(80, 20), { top: 12, bottom: 12, left: 0, right: 0 });
// Already big enough: never negative.
assert.deepEqual(hitSlopFor(52), { top: 0, bottom: 0, left: 0, right: 0 });

console.log('uiTokens: all assertions passed');
