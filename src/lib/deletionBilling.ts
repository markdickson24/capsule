import type { CustomerInfo } from 'react-native-purchases';

export type DeletionBilling = 'renews' | 'lifetime' | 'maybe' | null;

/**
 * What the delete-account sheet has to say about money. Deleting the account
 * does not cancel an Apple subscription.
 */
export function deletionBilling(
  info: CustomerInfo | null,
  isPro: boolean,
  loading: boolean,
): DeletionBilling {
  const subs = Object.values(info?.subscriptionsByProductIdentifier ?? {});
  const pro = info?.entitlements.active['Capsule Pro'];

  // First, because a lifetime buyer can still have an old monthly renewing.
  // willRenew is false during a billing issue, but Apple is still retrying.
  const stillBilling = subs.some(s =>
    s.isActive && (s.willRenew || (!!s.billingIssuesDetectedAt && !s.unsubscribeDetectedAt)));
  if (stillBilling || pro?.willRenew) return 'renews';

  // No expiry means a one-time purchase, unless we granted it ourselves.
  if (pro && pro.expirationDate === null && pro.store !== 'PROMOTIONAL') return 'lifetime';

  // A cancelled subscription or a grant: nothing more will be charged.
  if (pro || subs.some(s => s.isActive)) return null;

  // RevenueCat told us nothing, so only a confirmed free account is silent.
  return isPro || loading ? 'maybe' : null;
}
