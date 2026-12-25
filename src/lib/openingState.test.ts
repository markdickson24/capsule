import assert from 'node:assert/strict';
import { FAILSAFE_MS, OPENING_MS, openingState, shouldDismiss } from './openingState';

// Animation over but auth still restoring: hold the finished wordmark.
assert.equal(shouldDismiss({ finished: true, ready: false, timedOut: false }), false);
// Fast launch: the app is ready early, the animation still plays all the way.
assert.equal(shouldDismiss({ finished: false, ready: true, timedOut: false }), false);
assert.equal(shouldDismiss({ finished: true, ready: true, timedOut: false }), true);
// Offline or a hung restore: it can't trap the user.
assert.equal(shouldDismiss({ finished: false, ready: false, timedOut: true }), true);
assert.ok(FAILSAFE_MS > OPENING_MS);

// A tree with no opening holds nothing back.
assert.equal(openingState.isHolding(), false);
let calls = 0;
const off = openingState.subscribe(() => { calls++; });
openingState.begin();
assert.equal(openingState.isHolding(), true);
openingState.setReady(true);
openingState.setReady(true); // unchanged: listeners stay quiet
assert.equal(calls, 2);
openingState.finish();
assert.equal(openingState.isHolding(), false);
// Sign-out, or the app returning from the background, never replays it.
openingState.begin();
assert.equal(openingState.isDone(), true);
assert.equal(openingState.isHolding(), false);
off();

console.log('openingState: all assertions passed');
