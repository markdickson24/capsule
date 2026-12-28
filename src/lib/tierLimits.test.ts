// Run with: npx tsx src/lib/tierLimits.test.ts
// Mirrors the src/lib/recurrence.test.ts precedent (no jest in this repo).
import assert from 'node:assert/strict';
import {
  canExport,
  capsuleCap,
  entitlementsResolved,
  limitsForCapsule,
  limitsForTier,
  resolveIsPro,
  tierFromIsPro,
  TIER_LIMITS,
  unsyncedPlan,
  videoCapTier,
} from './tierLimits';

assert.equal(limitsForTier('free').activeCapsules, 3);
assert.equal(limitsForTier('pro').activeCapsules, Infinity);
assert.equal(limitsForTier('free').videoSeconds, 30);
assert.equal(limitsForTier('pro').videoSeconds, 120);
// fail-safe: unknown/null → free
assert.deepEqual(limitsForTier(undefined), TIER_LIMITS.free);
assert.deepEqual(limitsForTier(null), TIER_LIMITS.free);
assert.deepEqual(limitsForTier('premium'), TIER_LIMITS.free);
assert.equal(tierFromIsPro(true), 'pro');
assert.equal(tierFromIsPro(false), 'free');

// A dorm group raises people and items; everything else still follows the tier.
assert.deepEqual(limitsForCapsule('pro', { member_limit: 200, photo_limit: 3000 }),
  { ...TIER_LIMITS.pro, membersPerCapsule: 200, photosPerCapsule: 3000 });
assert.deepEqual(limitsForCapsule('free', { member_limit: null, photo_limit: null }), TIER_LIMITS.free);
assert.deepEqual(limitsForCapsule('free', { member_limit: 200, photo_limit: null }),
  { ...TIER_LIMITS.free, membersPerCapsule: 200 });
assert.deepEqual(limitsForCapsule('pro'), TIER_LIMITS.pro);
assert.deepEqual(limitsForCapsule(null, null), TIER_LIMITS.free);

// resolveIsPro: either source alone is sufficient. The two can legitimately
// disagree — a server-granted tier has no RevenueCat purchase behind it, and a
// fresh purchase beats the webhook to the DB — so neither may veto the other.
assert.equal(resolveIsPro(true, 'pro'), true);
assert.equal(resolveIsPro(true, 'free'), true);   // purchase not yet mirrored by the webhook
assert.equal(resolveIsPro(false, 'pro'), true);   // server-granted, or RevenueCat unreachable
assert.equal(resolveIsPro(false, 'free'), false);
// fail-safe: an unresolved or unrecognised tier must not by itself grant Pro
assert.equal(resolveIsPro(false, null), false);
assert.equal(resolveIsPro(false, undefined), false);
assert.equal(resolveIsPro(false, 'premium'), false);
// ...but it must not revoke a live RevenueCat entitlement either
assert.equal(resolveIsPro(true, null), true);

// entitlementsResolved: may a gate act on the current isPro value yet?
// Both answered — decide.
assert.equal(entitlementsResolved('known', 'known'), true);
// One answered, the other can't. One definite answer is enough to decide.
assert.equal(entitlementsResolved('known', 'unavailable'), true);
assert.equal(entitlementsResolved('unavailable', 'known'), true);
// Web: the SDK stub never has an opinion, so the DB alone decides.
assert.equal(entitlementsResolved('unavailable', 'known'), true);
// Still waiting — acting now is what false-gates a Pro user mid-fetch.
assert.equal(entitlementsResolved('pending', 'pending'), false);
assert.equal(entitlementsResolved('pending', 'known'), false);
assert.equal(entitlementsResolved('known', 'pending'), false);
assert.equal(entitlementsResolved('pending', 'unavailable'), false);
// NEITHER source could answer: isPro is false only because we know nothing.
// Acting on that would paywall a paying user, so this must never read resolved.
assert.equal(entitlementsResolved('unavailable', 'unavailable'), false);

// videoCapTier — webhook-desync case (Oct 2026): a paying owner whose DB tier
// never flipped must still get the Pro video cap in their own capsule.
assert.equal(limitsForTier(videoCapTier('free', true, true, false)).videoSeconds, 120);
// Entitlements still loading on the owner's own capsule: fail open, never trim on a guess.
assert.equal(limitsForTier(videoCapTier('free', true, false, true)).videoSeconds, 120);
// Owner confirmed free: DB tier stands.
assert.equal(limitsForTier(videoCapTier('free', true, false, false)).videoSeconds, 30);
// Guest in a free host's capsule: the guest's own Pro must NOT lift the host's cap.
assert.equal(limitsForTier(videoCapTier('free', false, true, false)).videoSeconds, 30);
assert.equal(limitsForTier(videoCapTier('free', false, false, true)).videoSeconds, 30);
// Pro host: guest gets 120s regardless of their own tier.
assert.equal(limitsForTier(videoCapTier('pro', false, false, false)).videoSeconds, 120);
// Missing owner embed still fails safe to free for someone else's capsule.
assert.equal(limitsForTier(videoCapTier(undefined, false, true, false)).videoSeconds, 30);

// A capsule's cap. A normal one follows its owner's tier, as before.
assert.deepEqual(capsuleCap({ owner: { subscription_tier: 'free' } }, 'photosPerCapsule'), { cap: 20, fromGroup: false });
assert.deepEqual(capsuleCap(null, 'membersPerCapsule'), { cap: 10, fromGroup: false });
// A dorm week: the group's number, which the app never names or sells.
const dorm = { from_schedule: true, owner: { subscription_tier: 'pro' }, group: { member_limit: 200, photo_limit: 3000 } };
assert.deepEqual(capsuleCap(dorm, 'membersPerCapsule'), { cap: 200, fromGroup: true });
assert.deepEqual(capsuleCap(dorm, 'photosPerCapsule'), { cap: 3000, fromGroup: true });
// An ordinary group's week has no limits of its own.
assert.deepEqual(
  capsuleCap({ ...dorm, group: { member_limit: null, photo_limit: null } }, 'membersPerCapsule'),
  { cap: 50, fromGroup: false },
);
// Invited to a week of a group I'm not in: I can't read its limits, so only the server can say.
assert.equal(capsuleCap({ ...dorm, group: null }, 'membersPerCapsule'), null);

// canExport: the owner only. Export has no server gate, so a purchase the webhook
// hasn't mirrored yet counts, and an unknown plan fails open.
assert.equal(canExport('pro', true, false, false), true);
assert.equal(canExport('free', true, true, false), true);   // just bought
assert.equal(canExport('free', true, false, true), true);   // still loading
assert.equal(canExport('free', true, false, false), false);
assert.equal(canExport(undefined, true, false, false), false);
assert.equal(canExport('pro', false, true, false), false);  // guest

// unsyncedPlan: wording only, for caps the server still enforces on the DB tier.
assert.equal(unsyncedPlan('free', true, true, false), 'syncing');
assert.equal(unsyncedPlan('free', true, false, true), 'checking');
assert.equal(unsyncedPlan('free', true, true, true), 'checking');
assert.equal(unsyncedPlan('free', true, false, false), null); // really free: sell
assert.equal(unsyncedPlan('pro', true, true, false), null);   // caught up
assert.equal(unsyncedPlan('pro', true, false, true), null);
assert.equal(unsyncedPlan('free', false, true, false), null); // guest

console.log('tierLimits.test.ts: all assertions passed');
