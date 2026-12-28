import assert from 'node:assert/strict';
import { deletionBilling } from './deletionBilling';

const sub = (over: object = {}) => ({
  isActive: true, willRenew: true, billingIssuesDetectedAt: null, unsubscribeDetectedAt: null, ...over,
});
const info = (subs: Record<string, object> = {}, pro?: object): any => ({
  subscriptionsByProductIdentifier: subs,
  activeSubscriptions: Object.entries(subs).filter(([, s]: any) => s.isActive).map(([id]) => id),
  entitlements: { active: pro ? { 'Capsule Pro': pro } : {} },
});
const lifetime = { willRenew: false, expirationDate: null, store: 'APP_STORE' };
const dated = { willRenew: false, expirationDate: '2027-02-01T00:00:00Z', store: 'APP_STORE' };

// A monthly subscriber: Apple keeps charging after the account is gone.
assert.equal(deletionBilling(info({ monthly: sub() }, { ...dated, willRenew: true }), true, false), 'renews');
// Bought lifetime but never cancelled the old monthly: the monthly still bills.
assert.equal(deletionBilling(info({ monthly: sub() }, lifetime), true, false), 'renews');
// Card declined, in grace period: Apple is still trying to charge.
assert.equal(deletionBilling(info({ monthly: sub({ willRenew: false, billingIssuesDetectedAt: 'x' }) }, dated), true, false), 'renews');
// Lifetime only.
assert.equal(deletionBilling(info({}, lifetime), true, false), 'lifetime');
// Cancelled, running out its paid period: nothing more is charged.
assert.equal(deletionBilling(info({ monthly: sub({ willRenew: false, unsubscribeDetectedAt: 'x' }) }, dated), true, false), null);
// A comp grant was never paid for.
assert.equal(deletionBilling(info({}, { ...lifetime, store: 'PROMOTIONAL' }), true, false), null);
// Never bought anything.
assert.equal(deletionBilling(info(), false, false), null);
// A lapsed subscription from last year.
assert.equal(deletionBilling(info({ monthly: sub({ isActive: false, willRenew: false }) }), false, false), null);
// Entitlements still loading: never assume free.
assert.equal(deletionBilling(null, false, true), 'maybe');
assert.equal(deletionBilling(info(), false, true), 'maybe');
// Pro only in our database (RevenueCat not answering, or knows of nothing).
assert.equal(deletionBilling(null, true, false), 'maybe');
assert.equal(deletionBilling(info(), true, false), 'maybe');
// Free according to the database, RevenueCat silent.
assert.equal(deletionBilling(null, false, false), null);

console.log('deletionBilling: all assertions passed');
