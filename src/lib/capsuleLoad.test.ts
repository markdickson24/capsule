import assert from 'node:assert/strict';
import { judgeLoad, markAnswered, markUnlocked, newLoadOrder, photosStale, startLoad } from './capsuleLoad';

// Two loads in order: each result is applied.
let o = newLoadOrder();
const a = startLoad(o);
assert.equal(judgeLoad(o, a, 'active'), 'apply');
markAnswered(o, a);
const b = startLoad(o);
assert.equal(judgeLoad(o, b, 'active'), 'apply');

// The newer load answered first: the older answer, or its failure, is dropped.
o = newLoadOrder();
const slow = startLoad(o);
const fast = startLoad(o);
markAnswered(o, fast);
assert.equal(judgeLoad(o, slow, 'active'), 'drop');
assert.equal(judgeLoad(o, slow, null), 'drop');

// A newer load that failed or is still pending does not cost us the older answer.
o = newLoadOrder();
const first = startLoad(o);
startLoad(o);
assert.equal(judgeLoad(o, first, 'active'), 'apply');

// A load begun before the unlock still says 'active': ask again, don't re-lock.
o = newLoadOrder();
const before = startLoad(o);
markUnlocked(o);
assert.equal(judgeLoad(o, before, 'active'), 'reload');
// ...one that already saw the unlock is fine, and so is its failure.
assert.equal(judgeLoad(o, before, 'unlocked'), 'apply');
assert.equal(judgeLoad(o, before, null), 'apply');
// A load started after the unlock wins, whatever it says.
const after = startLoad(o);
assert.equal(judgeLoad(o, after, 'active'), 'apply');

// Photos: a fetch begun before the unlock or overtaken by a newer answer is stale.
o = newLoadOrder();
const early = startLoad(o);
assert.equal(photosStale(o, early), false);
markUnlocked(o);
assert.equal(photosStale(o, early), true);
const forced = startLoad(o);
const later = startLoad(o);
assert.equal(photosStale(o, forced), false);
markAnswered(o, later);
assert.equal(photosStale(o, forced), true);
assert.equal(photosStale(o, later), false);

// Cached rows carry the last answer's number: fine on a fresh mount, but they
// never overtake a forced fetch still running, and lose once it has answered.
o = newLoadOrder();
const cached = o.applied;
assert.equal(photosStale(o, cached), false);
const refetch = startLoad(o);
assert.equal(photosStale(o, refetch), false);
markAnswered(o, refetch);
assert.equal(photosStale(o, cached), true);

console.log('capsuleLoad: all assertions passed');
