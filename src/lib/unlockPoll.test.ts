import assert from 'node:assert/strict';
import { nextUnlockCheck } from './unlockPoll';

const now = Date.parse('2026-12-27T12:00:00Z');
const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const row = (ms: number, over: object = {}) => ({
  status: 'active', unlock_mode: 'time', unlock_at: new Date(now + ms).toISOString(), archived_at: null, ...over,
});

// Nothing on the list.
assert.equal(nextUnlockCheck([], now), null);
// Unlocks in an hour: wake just after it.
assert.equal(nextUnlockCheck([row(HOUR)], now), HOUR + SEC);
// Exactly a day out still arms; further than that doesn't.
assert.equal(nextUnlockCheck([row(24 * HOUR)], now), 24 * HOUR + SEC);
assert.equal(nextUnlockCheck([row(24 * HOUR + 1)], now), null);
// At the moment, or waiting on the cron: poll.
assert.equal(nextUnlockCheck([row(SEC)], now), 15 * SEC);
assert.equal(nextUnlockCheck([row(-30 * SEC)], now), 15 * SEC);
assert.equal(nextUnlockCheck([row(-5 * MIN)], now), 15 * SEC);
// A 'both' capsule whose group never met stays overdue for ever: stop polling.
assert.equal(nextUnlockCheck([row(-5 * MIN - 1, { unlock_mode: 'both' })], now), null);
// ...and it must not hide another capsule's upcoming unlock.
assert.equal(nextUnlockCheck([row(-3 * 24 * HOUR, { unlock_mode: 'both' }), row(10 * MIN)], now), 10 * MIN + SEC);
// The soonest check wins.
assert.equal(nextUnlockCheck([row(HOUR), row(-SEC), row(10 * SEC)], now), 11 * SEC);
// Already open, proximity (placeholder date) and archived rows never poll.
assert.equal(nextUnlockCheck([
  row(-SEC, { status: 'unlocked' }),
  row(-SEC, { unlock_mode: 'proximity' }),
  row(-SEC, { archived_at: '2026-12-01T00:00:00Z' }),
], now), null);
// A bad date is skipped, not turned into NaN.
assert.equal(nextUnlockCheck([row(0, { unlock_at: 'nope' }), row(HOUR)], now), HOUR + SEC);

console.log('unlockPoll: all assertions passed');
