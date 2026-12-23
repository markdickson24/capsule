import assert from 'node:assert/strict';
import { keyboardOverlap, sheetBottomPadding } from './keyboardOverlap';

// iPhone 15: the keyboard, then the same keyboard with the suggestion bar.
assert.equal(keyboardOverlap(852, 561), 291);
assert.equal(keyboardOverlap(852, 516), 336);
// Dismissed: iOS reports a frame at (or below) the bottom edge.
assert.equal(keyboardOverlap(852, 852), 0);
assert.equal(keyboardOverlap(667, 700), 0);

// The sheet sits 15 above whatever is really covered.
assert.equal(sheetBottomPadding(336, 44), 351);
assert.equal(sheetBottomPadding(0, 44), 44);

console.log('keyboardOverlap: all assertions passed');
