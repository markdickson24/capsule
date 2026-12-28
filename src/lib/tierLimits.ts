// Single source of truth for Capsule Pro tier limits. All caps key off the
// capsule OWNER's tier (monetize the host; guests never pay). Extensible to a
// future 'premium' tier by adding one literal below.
//
// ⚠️ The `free.activeCapsules` value (3) is ALSO hardcoded server-side in
// create_capsule_with_owner (migration 20260721120000). Keep both in sync.
export type Tier = 'free' | 'pro';

export interface TierLimits {
  activeCapsules: number;    // max non-unlocked capsules a host may own
  membersPerCapsule: number; // max members (joined + pending) in a host's capsule
  photosPerCapsule: number;  // max media items in a host's capsule
  videoSeconds: number;      // max video clip length in a host's capsule
}

export const TIER_LIMITS: Record<Tier, TierLimits> = {
  free: { activeCapsules: 3, membersPerCapsule: 10, photosPerCapsule: 20, videoSeconds: 30 },
  pro: { activeCapsules: Infinity, membersPerCapsule: 50, photosPerCapsule: 1000, videoSeconds: 120 },
};

/** Limits for a tier string; unknown/null falls back to free (fail safe). */
export function limitsForTier(tier: string | null | undefined): TierLimits {
  return TIER_LIMITS[tier as Tier] ?? TIER_LIMITS.free;
}

/** A capsule's limits: a group (a dorm) can raise people and items; the rest follows the tier. */
// Group numbers are groups.member_limit / photo_limit, set by hand (docs/architecture/groups.md).
export function limitsForCapsule(
  tier: string | null | undefined,
  group?: { member_limit: number | null; photo_limit: number | null } | null,
): TierLimits {
  const limits = limitsForTier(tier);
  return {
    ...limits,
    membersPerCapsule: group?.member_limit ?? limits.membersPerCapsule,
    photosPerCapsule: group?.photo_limit ?? limits.photosPerCapsule,
  };
}

/**
 * One cap for one capsule row. `fromGroup` marks a group's own number, which is
 * never shown or sold. null = only the server knows: a group's scheduled
 * capsule whose group I can't read (in the capsule, not in the group).
 */
export function capsuleCap(
  capsule: {
    from_schedule?: boolean;
    owner?: { subscription_tier: string | null } | null;
    group?: { member_limit: number | null; photo_limit: number | null } | null;
  } | null | undefined,
  key: 'membersPerCapsule' | 'photosPerCapsule',
): { cap: number; fromGroup: boolean } | null {
  if (capsule?.from_schedule && !capsule.group) return null;
  const own = key === 'membersPerCapsule' ? capsule?.group?.member_limit : capsule?.group?.photo_limit;
  return {
    cap: limitsForCapsule(capsule?.owner?.subscription_tier, capsule?.group)[key],
    fromGroup: own != null,
  };
}

/** What a capsule with a group's own limit says when full: no number, no upgrade. */
export const GROUP_FULL_MESSAGE = 'This capsule is full.';

export function tierFromIsPro(isPro: boolean): Tier {
  return isPro ? 'pro' : 'free';
}

/**
 * Resolve UI-level Pro from BOTH sources of truth.
 *
 * Pro can exist in two places that legitimately disagree:
 *   - the RevenueCat entitlement (what the device's SDK has synced), and
 *   - `users.subscription_tier` (what the webhook wrote, and what every
 *     server-side gate actually enforces).
 *
 * Reading only RevenueCat — which is what this used to do — showed the free UI
 * to genuinely-Pro users whenever the two diverged: a tier granted server-side
 * with no purchase behind it (comps, support grants, the App Store reviewer
 * account), a `getCustomerInfo()` failure at cold start, a `logIn()` that never
 * landed so the entitlement stayed on the anonymous customer, or web, where the
 * SDK stub always reports false. Those users were paywalled out of custom
 * colors, recurring groups, extra capsules and long video.
 *
 * So either source alone grants Pro; neither may veto the other. An unresolved
 * or unrecognised tier is treated as "no signal", never as a revocation.
 *
 * Still UI-only. `guard_subscription_tier` makes that column server-writable
 * only, so this is no weaker than trusting the SDK — but real enforcement stays
 * server-side either way.
 */
export function resolveIsPro(
  rcEntitlementActive: boolean,
  dbTier: string | null | undefined,
): boolean {
  return rcEntitlementActive || dbTier === 'pro';
}

/**
 * How far along one Pro source is.
 *   pending     — still fetching; no answer yet
 *   known       — answered definitively (Pro or not Pro)
 *   unavailable — cannot answer: retries exhausted, or the web SDK stub, which
 *                 by design never has an opinion
 */
export type SourceState = 'pending' | 'known' | 'unavailable';

/**
 * May a gate act on the current `isPro` value yet?
 *
 * `isPro` is a boolean, so it cannot distinguish "confirmed not Pro" from
 * "nobody could tell us". Gating on that ambiguity is precisely what paywalls a
 * paying customer, so callers must consult this before acting.
 *
 * Requires that nothing is still pending AND that at least one source actually
 * answered. If both come back unavailable — offline cold start, RevenueCat down
 * and the DB read failed — `isPro` is false purely from absence of evidence, and
 * every gate must hold off rather than treat that as "free".
 *
 * Holding off is safe in both directions: creation gates fall through to the
 * server RPC, which knows the true tier, and cosmetic gates simply render
 * nothing rather than mis-selling Pro to someone who already owns it.
 */
export function entitlementsResolved(rc: SourceState, db: SourceState): boolean {
  if (rc === 'pending' || db === 'pending') return false;
  return rc === 'known' || db === 'known';
}

/**
 * The tier that sets the VIDEO-LENGTH cap for one target capsule.
 *
 * Normally the owner's mirrored `users.subscription_tier`. But when the current
 * user owns the capsule, their own live entitlement (`useEntitlements`) is also
 * trusted: the DB tier only flips via the RevenueCat webhook, and when that
 * webhook failed (Oct 2026 — a secret mismatch 401'd every delivery) a paying
 * owner was capped at 30s in their own capsule while every isPro-gated screen
 * correctly showed them Pro.
 *
 * While entitlements are still loading this fails OPEN to Pro, matching
 * submitCapsule's pendingMedia trim: video length has no server backstop, and
 * trimming a paying user's clip on a guess is irreversible.
 *
 * Video only. Photo/member caps are enforced by server triggers on the DB tier,
 * so loosening them client-side would just turn a clear gate into a failed upload.
 */
export function videoCapTier(
  ownerDbTier: string | null | undefined,
  ownedByCurrentUser: boolean,
  currentUserIsPro: boolean,
  entitlementsLoading: boolean,
): string | null | undefined {
  if (ownedByCurrentUser && (currentUserIsPro || entitlementsLoading)) return 'pro';
  return ownerDbTier;
}

/**
 * May this user export the capsule? Owner only. Export has no server gate, so
 * the owner's own live Pro counts before the webhook lands, and loading fails open.
 */
export function canExport(
  ownerDbTier: string | null | undefined,
  ownedByCurrentUser: boolean,
  currentUserIsPro: boolean,
  entitlementsLoading: boolean,
): boolean {
  return ownedByCurrentUser
    && videoCapTier(ownerDbTier, ownedByCurrentUser, currentUserIsPro, entitlementsLoading) === 'pro';
}

/**
 * Why an owner at a free cap shouldn't be sold Pro: they have it and the webhook
 * hasn't set the DB tier yet ('syncing'), or we don't know ('checking').
 * Wording only: photo and member caps stay on the DB tier, as the triggers do.
 */
export function unsyncedPlan(
  ownerDbTier: string | null | undefined,
  ownedByCurrentUser: boolean,
  currentUserIsPro: boolean,
  entitlementsLoading: boolean,
): 'syncing' | 'checking' | null {
  if (!ownedByCurrentUser || ownerDbTier === 'pro') return null;
  if (entitlementsLoading) return 'checking';
  return currentUserIsPro ? 'syncing' : null;
}
