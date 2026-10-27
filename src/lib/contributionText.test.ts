import assert from 'node:assert/strict';
import { contributionSummary, contributionTitle } from '../../supabase/functions/_shared/contributionText';

// The Breakaway upload: 57 items, 33 of them videos.
assert.equal(contributionSummary(57, 33), '24 photos and 33 videos');
assert.equal(contributionTitle(57, 33), '📸 New photos and videos');

// Photos only — unchanged from the old copy.
assert.equal(contributionSummary(3, 0), '3 photos');
assert.equal(contributionSummary(1, 0), '1 photo');
assert.equal(contributionTitle(3, 0), '📸 New photos added');

// Videos only.
assert.equal(contributionSummary(2, 2), '2 videos');
assert.equal(contributionSummary(1, 1), '1 video');
assert.equal(contributionTitle(1, 1), '🎬 New videos added');

// Singulars on both sides.
assert.equal(contributionSummary(2, 1), '1 photo and 1 video');

// A row staged before the video_count column existed reads videos as 0
// (or null from an older function): treated as all photos, the old copy.
assert.equal(contributionSummary(4, 0), '4 photos');
assert.equal(contributionSummary(4, null as unknown as number), '4 photos');

// Corrupt counts never produce negative or nonsense text.
assert.equal(contributionSummary(2, 5), '2 videos');
assert.equal(contributionSummary(0, 0), '0 photos');

console.log('contributionText: all assertions passed');
