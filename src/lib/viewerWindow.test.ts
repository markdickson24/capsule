import assert from 'node:assert/strict';
import { mountedSlides, shouldMountVideoPlayer } from './viewerWindow';

// The video on screen gets a player.
assert.equal(shouldMountVideoPlayer(4, 4), true);
// The neighbours on either side are preloaded so a swipe lands on a loaded video.
assert.equal(shouldMountVideoPlayer(3, 4), true);
assert.equal(shouldMountVideoPlayer(5, 4), true);
// Anything further away holds no player: opening the viewer on a capsule with
// 40 videos must not create 40 AVPlayers on the main thread (REACT-NATIVE-H/K).
assert.equal(shouldMountVideoPlayer(2, 4), false);
assert.equal(shouldMountVideoPlayer(6, 4), false);
assert.equal(shouldMountVideoPlayer(39, 0), false);
// First slide: only itself and the next one.
assert.equal(shouldMountVideoPlayer(0, 0), true);
assert.equal(shouldMountVideoPlayer(1, 0), true);

// A dorm week: only the slides around the one on screen exist at all.
assert.deepEqual(mountedSlides(2300, 1000), [998, 999, 1000, 1001, 1002]);
assert.deepEqual(mountedSlides(2300, 0), [0, 1, 2]);
assert.deepEqual(mountedSlides(2300, 2299), [2297, 2298, 2299]);
// The item on screen just moved (people before it were removed): both its old
// and new place are mounted, so the row never snaps onto an empty one.
assert.deepEqual(mountedSlides(2300, 1000, 10), [8, 9, 10, 11, 12, 998, 999, 1000, 1001, 1002]);
// The list shrank under the index, the item is gone (-1), or nothing is left.
assert.deepEqual(mountedSlides(3, 40, -1), [0, 1, 2]);
assert.deepEqual(mountedSlides(0, 0, -1), []);

console.log('viewerWindow: all assertions passed');
