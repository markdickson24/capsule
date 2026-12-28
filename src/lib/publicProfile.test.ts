import assert from 'node:assert/strict';
import { capsuleOrder, firstName, inviteSub, togetherCount, tileSub, type CapsuleTiming } from './publicProfile';

// Local-time constructors keep the calendar days the same in every timezone.
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();
const now = new Date(2026, 11, 22, 12).getTime();
const c = (over: Partial<CapsuleTiming> & { id?: string }): CapsuleTiming => ({
  id: 'a', status: 'active', unlock_at: at(2026, 12, 27), unlock_mode: 'time', unlocked_at: null, ...over,
});

// A sealed, dated capsule shows the weekday.
assert.equal(tileSub(c({}), now), 'Opens Sun, Dec 27');
// Early next year is clear without the year.
assert.equal(tileSub(c({ unlock_at: at(2027, 2, 14) }), now), 'Opens Sun, Feb 14, 2027');
// Nearly a year out, "Dec 20" alone would read as days ago.
assert.equal(tileSub(c({ unlock_at: at(2027, 12, 20) }), now), 'Opens Mon, Dec 20, 2027');
// A proximity capsule's date is a placeholder and never shown.
assert.equal(tileSub(c({ unlock_mode: 'proximity' }), now), 'Opens when you’re together');
// 'both' before its date still counts to the date; after it, only people are missing.
assert.equal(tileSub(c({ unlock_mode: 'both' }), now), 'Opens Sun, Dec 27');
assert.equal(tileSub(c({ unlock_mode: 'both', unlock_at: at(2026, 12, 1) }), now), 'Opens when you’re together');
// Due, but the cron hasn't flipped the status yet: no past "Opens" date.
assert.equal(tileSub(c({ unlock_at: at(2026, 12, 22, 11) }), now), 'Opening…');
// Opened: the real unlock time wins over the planned one.
assert.equal(tileSub(c({ status: 'unlocked', unlock_at: at(2026, 9, 1), unlocked_at: at(2026, 10, 3) }), now), 'Opened Oct 2026');
// Older rows have no unlocked_at.
assert.equal(tileSub(c({ status: 'unlocked', unlock_at: at(2025, 3, 3) }), now), 'Opened Mar 2025');
// A proximity capsule without it has no date worth showing.
assert.equal(tileSub(c({ status: 'unlocked', unlock_mode: 'proximity' }), now), 'Opened');

// Invite list wording.
assert.equal(inviteSub(c({ unlock_at: at(2026, 12, 23, 0) }), now), 'Opens tomorrow');
assert.equal(inviteSub(c({ unlock_at: at(2026, 12, 22, 20) }), now), 'Opens today');
assert.equal(inviteSub(c({ unlock_at: at(2026, 12, 29) }), now), 'Opens Dec 29');
assert.equal(inviteSub(c({ unlock_at: at(2028, 2, 14) }), now), 'Opens Feb 14, 2028');
assert.equal(inviteSub(c({ unlock_mode: 'proximity' }), now), 'Opens when you’re together');
assert.equal(inviteSub(c({ unlock_at: at(2026, 12, 21) }), now), 'Opening…');

// Sealed by soonest opening, then together, then opened newest first.
assert.deepEqual(capsuleOrder([
  c({ id: 'old', status: 'unlocked', unlocked_at: at(2025, 1, 1) }),
  c({ id: 'prox', unlock_mode: 'proximity', unlock_at: at(2020, 1, 1) }),
  c({ id: 'later', unlock_at: at(2027, 1, 5) }),
  c({ id: 'new', status: 'unlocked', unlocked_at: at(2026, 10, 1) }),
  c({ id: 'soon' }),
], now).map(x => x.id), ['soon', 'later', 'prox', 'new', 'old']);

// One capsule is singular.
assert.equal(togetherCount(1), '1 capsule together');
assert.equal(togetherCount(9), '9 capsules together');
// The invite subtitle uses the first name only.
assert.equal(firstName('  Jordan Lee '), 'Jordan');
assert.equal(firstName(''), 'They');

console.log('publicProfile: all assertions passed');
