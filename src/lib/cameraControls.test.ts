import assert from 'node:assert/strict';
import { capsuleSub, type Destination } from './previewDestination';
import {
  MAX_ZOOM, activeStop, cameraPill, cameraTarget, clampZoom, recordLimit, stopLabel, zoomStops,
} from './cameraControls';

const now = Date.parse('2026-12-24T12:00:00Z');
const lake: Destination = {
  id: 'lake', title: 'Lake Weekend', status: 'active', owner_id: 'u1', cover_key: null,
  unlock_at: '2099-01-04T12:00:00Z', unlock_mode: 'time', owner: { subscription_tier: 'free' },
};
const ski: Destination = { ...lake, id: 'ski', title: 'Ski Trip', owner_id: 'u2', owner: { subscription_tier: 'pro' } };

assert.equal(MAX_ZOOM, 5);
// iPhone with an ultra-wide lens gets 0.5×.
assert.deepEqual(zoomStops(0.5), [0.5, 1, 2, 5]);
// Front camera, or a phone without that lens.
assert.deepEqual(zoomStops(1), [1, 2, 5]);
// 0.5× then flip to front.
assert.equal(clampZoom(0.5, 1), 1);
// Pinching far past the top.
assert.equal(clampZoom(9, 0.5), 5);
// Pinched between stops: the lower one stays lit.
assert.equal(activeStop(1.4, [0.5, 1, 2, 5]), 1);
assert.equal(activeStop(0.7, [0.5, 1, 2, 5]), 0.5);
// The lit stop reads the real zoom; the others are just their number.
assert.equal(stopLabel(1, 1, true), '1×');
assert.equal(stopLabel(1, 1.44, true), '1.4×');
assert.equal(stopLabel(2, 1, false), '2');

// The remembered capsule is still active.
assert.equal(cameraTarget('lake', 'ready', [lake, ski]), 'lake');
// Unlocked since the last shot.
assert.equal(cameraTarget('gone', 'ready', [lake, ski]), undefined);
// Only one active capsule, so it's the one.
assert.equal(cameraTarget('gone', 'ready', [lake]), 'lake');
// Several capsules and none chosen yet.
assert.equal(cameraTarget(undefined, 'ready', [lake, ski]), undefined);
// Offline: keep what was chosen.
assert.equal(cameraTarget('lake', 'error', []), 'lake');
// Shot taken before the list arrives.
assert.equal(cameraTarget('lake', 'loading', []), 'lake');

// Several capsules, none chosen.
assert.deepEqual(cameraPill(undefined, 'ready', [lake, ski], undefined, now), { title: 'Pick a capsule after', sub: '' });
// Brand new account.
assert.deepEqual(cameraPill(undefined, 'ready', [], undefined, now), { title: 'No capsule yet', sub: 'Make one for your shots' });
// The list failed to load.
assert.deepEqual(cameraPill('lake', 'error', [], undefined, now), { title: 'Couldn’t load capsules', sub: 'Tap to try again' });
// The chosen capsule, with what's already inside.
assert.deepEqual(cameraPill('lake', 'ready', [lake], 12, now), { title: 'Lake Weekend', sub: capsuleSub(lake, 12, now) });
// Opened from a capsule, list still on its way: don't claim nothing is chosen.
assert.deepEqual(cameraPill('lake', 'loading', [], undefined, now), { title: '1 capsule', sub: '' });

// No capsule chosen yet: the longest limit.
assert.equal(recordLimit(undefined, 'u1', false, false), 120);
// A guest's own Pro doesn't count.
assert.equal(recordLimit(lake, 'u9', true, false), 30);
// The owner's live Pro does, even before the webhook lands.
assert.equal(recordLimit(lake, 'u1', true, false), 120);
// Entitlements still loading: don't cut a paying owner short.
assert.equal(recordLimit(lake, 'u1', false, true), 120);
// Pro host's capsule.
assert.equal(recordLimit(ski, 'u1', false, false), 120);

// "Add photos" on an opened capsule: it is never in the active list, but stays the target.
assert.equal(cameraTarget('old', 'ready', [lake], true), 'old');
assert.equal(cameraTarget('old', 'ready', [], true), 'old');
assert.deepEqual(cameraPill('old', 'ready', [lake], undefined, now, 'Last Summer'), { title: 'Last Summer', sub: 'Already open' });
// No active capsules at all: still the opened one, not "No capsule yet".
assert.deepEqual(cameraPill('old', 'ready', [], undefined, now, 'Last Summer'), { title: 'Last Summer', sub: 'Already open' });
// Offline: the list still needs a retry, like any other target.
assert.deepEqual(cameraPill('old', 'error', [], undefined, now, 'Last Summer'), { title: 'Couldn’t load capsules', sub: 'Tap to try again' });

// A capsule that refuses uploads is never the target.
const shut: Destination = { ...ski, refusal: 'Closed to new photos' };
assert.equal(cameraTarget('ski', 'ready', [lake, shut, { ...lake, id: 'b' }]), undefined);
// The only one that takes photos.
assert.equal(cameraTarget(undefined, 'ready', [lake, shut]), 'lake');
assert.equal(cameraTarget(undefined, 'ready', [shut]), undefined);

console.log('cameraControls: all assertions passed');
