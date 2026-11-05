import assert from 'node:assert/strict';
import {
  decideReviewPrompt, markViewed, parseReviewState,
  EMPTY_REVIEW_STATE, REVIEW_COOLDOWN_MS, REVIEW_MAX_PROMPTS, type ReviewPromptState,
} from './reviewPrompt';

const T0 = 1_800_000_000_000;
const seeded: ReviewPromptState = { ...EMPTY_REVIEW_STATE, seeded: true };

// First run after the update: an existing user's old unlocked capsules become
// the baseline and do not prompt.
{
  const r = decideReviewPrompt({ state: EMPTY_REVIEW_STATE, unlockedIds: ['old1', 'old2'], now: T0, blocked: false });
  assert.equal(r.prompt, false);
  assert.equal(r.next.seeded, true);
  assert.deepEqual(r.next.handled, ['old1', 'old2']);
}

// Opening a baseline capsule later never prompts.
{
  const s = markViewed({ ...seeded, handled: ['old1'] }, 'old1');
  assert.deepEqual(s.viewed, []);
  const r = decideReviewPrompt({ state: s, unlockedIds: ['old1'], now: T0, blocked: false });
  assert.equal(r.prompt, false);
}

// A capsule unlocks after seeding, but the user hasn't opened it yet: no prompt.
{
  const r = decideReviewPrompt({ state: seeded, unlockedIds: ['c1'], now: T0, blocked: false });
  assert.equal(r.prompt, false);
  assert.equal(r.next, seeded);
}

// User opens the newly unlocked capsule, returns to Home: prompt, and it's consumed.
{
  const s = markViewed(seeded, 'c1');
  const r = decideReviewPrompt({ state: s, unlockedIds: ['c1'], now: T0, blocked: false });
  assert.equal(r.prompt, true);
  assert.equal(r.next.promptCount, 1);
  assert.equal(r.next.lastPromptAt, T0);
  assert.deepEqual(r.next.handled, ['c1']);
  assert.deepEqual(r.next.viewed, []);
  // Next Home visit: nothing left to prompt for.
  const again = decideReviewPrompt({ state: r.next, unlockedIds: ['c1'], now: T0 + 1000, blocked: false });
  assert.equal(again.prompt, false);
}

// Viewed while still locked in the cache (viewed id not unlocked per Home's data): wait.
{
  const s = markViewed(seeded, 'c1');
  const r = decideReviewPrompt({ state: s, unlockedIds: [], now: T0, blocked: false });
  assert.equal(r.prompt, false);
  assert.deepEqual(r.next.viewed, ['c1']);
}

// Tour running or a system prompt just shown: hold off, keep the candidate for later.
{
  const s = markViewed(seeded, 'c1');
  const r = decideReviewPrompt({ state: s, unlockedIds: ['c1'], now: T0, blocked: true });
  assert.equal(r.prompt, false);
  assert.equal(r.next, s);
  const later = decideReviewPrompt({ state: r.next, unlockedIds: ['c1'], now: T0 + 5000, blocked: false });
  assert.equal(later.prompt, true);
}

// A second unlock 30 days after a prompt: inside the 120-day cooldown, so no
// prompt, and the unlock is consumed (no stale ask months later).
{
  const s = markViewed({ ...seeded, handled: ['c1'], lastPromptAt: T0, promptCount: 1 }, 'c2');
  const r = decideReviewPrompt({ state: s, unlockedIds: ['c1', 'c2'], now: T0 + 30 * 86_400_000, blocked: false });
  assert.equal(r.prompt, false);
  assert.deepEqual(r.next.handled, ['c1', 'c2']);
  assert.deepEqual(r.next.viewed, []);
  assert.equal(r.next.promptCount, 1);
}

// A new unlock after the cooldown has passed prompts again.
{
  const s = markViewed({ ...seeded, handled: ['c1'], lastPromptAt: T0, promptCount: 1 }, 'c3');
  const r = decideReviewPrompt({ state: s, unlockedIds: ['c1', 'c3'], now: T0 + REVIEW_COOLDOWN_MS, blocked: false });
  assert.equal(r.prompt, true);
  assert.equal(r.next.promptCount, 2);
}

// Lifetime cap reached: never prompt again, even long after.
{
  const s = markViewed({ ...seeded, lastPromptAt: T0, promptCount: REVIEW_MAX_PROMPTS }, 'c9');
  const r = decideReviewPrompt({ state: s, unlockedIds: ['c9'], now: T0 + 10 * REVIEW_COOLDOWN_MS, blocked: false });
  assert.equal(r.prompt, false);
  assert.deepEqual(r.next.handled, ['c9']);
}

// Two capsules viewed before returning Home: one prompt covers both.
{
  const s = markViewed(markViewed(seeded, 'a'), 'b');
  const r = decideReviewPrompt({ state: s, unlockedIds: ['a', 'b'], now: T0, blocked: false });
  assert.equal(r.prompt, true);
  assert.deepEqual(r.next.handled, ['a', 'b']);
}

// markViewed is idempotent (detail screen re-renders / re-focuses).
{
  const once = markViewed(seeded, 'c1');
  assert.equal(markViewed(once, 'c1'), once);
}

// Persisted state: missing or corrupt storage starts fresh; bad fields are dropped.
{
  assert.deepEqual(parseReviewState(null), EMPTY_REVIEW_STATE);
  assert.deepEqual(parseReviewState('{not json'), EMPTY_REVIEW_STATE);
  const p = parseReviewState(JSON.stringify({ seeded: true, handled: ['x', 3], viewed: 'nope', lastPromptAt: 'y', promptCount: 2 }));
  assert.deepEqual(p, { seeded: true, handled: ['x'], viewed: [], lastPromptAt: null, promptCount: 2 });
}

console.log('reviewPrompt: all assertions passed');
