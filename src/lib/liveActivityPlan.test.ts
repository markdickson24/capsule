import assert from 'node:assert/strict';
import {
  effectiveLiveActivityEnabled,
  liveActivityDeadline,
  liveActivityWindowStart,
  desiredActivities,
  liveActivityStartConfig,
  liveActivityState,
  planActivity,
  reconcileActivities,
  type LiveActivityCapsuleRow,
} from './liveActivityPlan';
import { paletteFor } from './homeCapsules';

// All instants are built with Date.UTC(...) — absolute, timezone-independent —
// so every assertion holds under both TZ=UTC and TZ=America/New_York.

const NOW = new Date(Date.UTC(2026, 6, 24, 12, 0)); // Fri Jul 24 2026 12:00 UTC

function row(over: Partial<LiveActivityCapsuleRow> = {}): LiveActivityCapsuleRow {
  return {
    id: 'c1',
    title: 'Wedding day',
    status: 'active',
    created_at: new Date(Date.UTC(2026, 6, 20, 9, 0)).toISOString(),
    contribution_start_at: null,
    contribution_lock_at: new Date(Date.UTC(2026, 6, 24, 18, 0)).toISOString(),
    unlock_at: new Date(Date.UTC(2026, 7, 1, 9, 0)).toISOString(),
    live_activity_enabled: true,
    live_activity_override: null,
    unlock_mode: 'time',
    owner_id: 'u1',
    cover_key: null,
    role: 'owner',
    ...over,
  };
}

// ---- effectiveLiveActivityEnabled: all four combinations ----
assert.equal(effectiveLiveActivityEnabled(row({ live_activity_enabled: true, live_activity_override: null })), true);
assert.equal(effectiveLiveActivityEnabled(row({ live_activity_enabled: false, live_activity_override: null })), false);
// An override wins over the capsule default in BOTH directions.
assert.equal(effectiveLiveActivityEnabled(row({ live_activity_enabled: false, live_activity_override: true })), true);
assert.equal(effectiveLiveActivityEnabled(row({ live_activity_enabled: true, live_activity_override: false })), false);

// ---- liveActivityDeadline: contribution_lock_at wins, unlock_at is fallback ----
assert.equal(
  liveActivityDeadline(row())!.toISOString(),
  '2026-07-24T18:00:00.000Z'
);
assert.equal(
  liveActivityDeadline(row({ contribution_lock_at: null }))!.toISOString(),
  '2026-08-01T09:00:00.000Z'
);
// Garbage date strings must not produce an Invalid Date that silently poisons
// the countdown — they resolve to null and the capsule is skipped.
assert.equal(liveActivityDeadline(row({ contribution_lock_at: 'not-a-date' })), null);

// ---- liveActivityWindowStart: contribution_start_at wins, created_at fallback ----
assert.equal(
  liveActivityWindowStart(row())!.toISOString(),
  '2026-07-20T09:00:00.000Z'
);
assert.equal(
  liveActivityWindowStart(row({ contribution_start_at: new Date(Date.UTC(2026, 6, 24, 8, 0)).toISOString() }))!.toISOString(),
  '2026-07-24T08:00:00.000Z'
);
// Garbage contribution_start_at must resolve to null, not silently fall back to created_at.
assert.equal(liveActivityWindowStart(row({ contribution_start_at: 'not-a-date' })), null);
// When windowStart is exactly now, the capsule IS in-window.
assert.equal(
  liveActivityWindowStart(row({ contribution_start_at: NOW.toISOString() }))!.toISOString(),
  NOW.toISOString()
);

// ---- desiredActivities ----
// Happy path: inside the window, enabled, active.
{
  const d = desiredActivities([row()], NOW);
  assert.equal(d.length, 1);
  assert.equal(d[0].capsuleId, 'c1');
  assert.equal(d[0].title, 'Wedding day');
  assert.equal(d[0].deadline.toISOString(), '2026-07-24T18:00:00.000Z');
  assert.equal(d[0].windowStart.toISOString(), '2026-07-20T09:00:00.000Z');
}
// Disabled by the capsule default.
assert.equal(desiredActivities([row({ live_activity_enabled: false })], NOW).length, 0);
// Disabled by the member's own override, even though the capsule default is on.
assert.equal(desiredActivities([row({ live_activity_override: false })], NOW).length, 0);
// Deadline already passed.
assert.equal(
  desiredActivities([row({ contribution_lock_at: new Date(Date.UTC(2026, 6, 24, 11, 0)).toISOString() })], NOW).length,
  0
);
// Deadline exactly now counts as over — the countdown would read zero.
assert.equal(
  desiredActivities([row({ contribution_lock_at: NOW.toISOString() })], NOW).length,
  0
);
// Window hasn't opened yet (start date in the future).
assert.equal(
  desiredActivities([row({ contribution_start_at: new Date(Date.UTC(2026, 6, 25, 9, 0)).toISOString() })], NOW).length,
  0
);
// Already unlocked — nothing left to contribute.
assert.equal(desiredActivities([row({ status: 'unlocked' })], NOW).length, 0);
// A row with no usable deadline at all is skipped, not crashed on.
assert.equal(
  desiredActivities([row({ contribution_lock_at: null, unlock_at: 'garbage' })], NOW).length,
  0
);
// Garbage contribution_start_at must exclude the capsule, not silently fall back.
assert.equal(
  desiredActivities([row({ contribution_start_at: 'not-a-date' })], NOW).length,
  0
);
// Window boundary: windowStart exactly at now means the capsule IS in-window.
assert.equal(
  desiredActivities([row({ contribution_start_at: NOW.toISOString() })], NOW).length,
  1
);
// Multiple capsules: only the eligible ones come back.
{
  const d = desiredActivities(
    [row({ id: 'a' }), row({ id: 'b', live_activity_enabled: false }), row({ id: 'c' })],
    NOW
  );
  assert.deepEqual(d.map(x => x.capsuleId), ['a', 'c']);
}

// ---- proximity: unlock_at is a placeholder ----
// No uploads deadline means there is nothing real to count down to.
assert.equal(liveActivityDeadline(row({ unlock_mode: 'proximity', contribution_lock_at: null })), null);
assert.equal(planActivity(row({ unlock_mode: 'proximity', contribution_lock_at: null }), NOW), null);
// With a deadline it gets a card, but never an opening date.
{
  const a = planActivity(row({ unlock_mode: 'proximity' }), NOW)!;
  assert.equal(a.deadline.toISOString(), '2026-07-24T18:00:00.000Z');
  assert.equal(a.openMode, 'together');
  assert.equal(a.opensAt, null);
}
// 'both' keeps its real date, including as the deadline fallback.
{
  const a = planActivity(row({ unlock_mode: 'both', contribution_lock_at: null }), NOW)!;
  assert.equal(a.openMode, 'both');
  assert.equal(a.deadline.toISOString(), '2026-08-01T09:00:00.000Z');
  assert.equal(a.opensAt!.toISOString(), '2026-08-01T09:00:00.000Z');
}
// An unreadable opening date is null, not an Invalid Date.
assert.equal(planActivity(row({ unlock_at: 'garbage' }), NOW)!.opensAt, null);

// ---- planActivity: what the card carries ----
{
  const a = planActivity(row({ cover_key: 'u1/c1/cover.jpg' }), NOW)!;
  assert.equal(a.openMode, 'time');
  assert.equal(a.canAdd, true);
  assert.deepEqual(a.gradient, paletteFor('c1').hero);
  assert.equal(a.coverKey, 'u1/c1/cover.jpg');
  assert.equal(a.ownerId, 'u1');
}
// A viewer sees the countdown without an Add button.
assert.equal(planActivity(row({ role: 'viewer' }), NOW)!.canAdd, false);
assert.equal(planActivity(row({ role: 'contributor' }), NOW)!.canAdd, true);
// Switching the toggle on plans a card before the saved setting says so.
assert.ok(planActivity(row({ live_activity_enabled: false, live_activity_override: false }), NOW));
assert.equal(planActivity(row({ status: 'unlocked' }), NOW), null);

// ---- what the native card is given ----
{
  const a = planActivity(row({ unlock_mode: 'proximity', role: 'viewer' }), NOW)!;
  // A failed count stays null (the running card keeps its number), and a
  // proximity capsule's placeholder date never reaches the card.
  const extras = { photoCount: null, memberCount: 4, coverFile: null };
  assert.deepEqual(liveActivityState(a, extras), {
    ...extras,
    openMode: 'together',
    opensAtMs: null,
    canAdd: false,
    deadlineMs: Date.UTC(2026, 6, 24, 18, 0),
  });
  assert.deepEqual(liveActivityStartConfig(a, extras, '#123456'), {
    ...liveActivityState(a, extras),
    capsuleId: 'c1',
    title: 'Wedding day',
    accentHex: '#123456',
    windowStartMs: Date.UTC(2026, 6, 20, 9, 0),
    gradient: paletteFor('c1').hero,
  });
}

// ---- reconcileActivities ----
{
  const desired = desiredActivities([row({ id: 'a' }), row({ id: 'b' })], NOW);
  // 'b' is already running; 'z' is running but no longer desired.
  const r = reconcileActivities(desired, ['b', 'z']);
  assert.deepEqual(r.toStart.map(x => x.capsuleId), ['a']);
  assert.deepEqual(r.toEnd, ['z']);
  assert.deepEqual(r.alreadyRunning.map(x => x.capsuleId), ['b']);
}
// Nothing desired, nothing running -> all empty, no throw.
{
  const r = reconcileActivities([], []);
  assert.deepEqual(r.toStart, []);
  assert.deepEqual(r.toEnd, []);
  assert.deepEqual(r.alreadyRunning, []);
}
// Everything running should stop when nothing is desired.
{
  const r = reconcileActivities([], ['x', 'y']);
  assert.deepEqual(r.toEnd, ['x', 'y']);
  assert.equal(r.toStart.length, 0);
}
// Duplicate active ids (defensive — OS shouldn't, but must not double-end).
{
  const r = reconcileActivities([], ['x', 'x']);
  assert.deepEqual(r.toEnd, ['x']);
}
// Sign-out guarantee: no signed-in user means the caller passes desired=[]
// (rows never fetched), which must route every currently-running activity
// into toEnd regardless of how many are running — this is what stops a
// stale capsule card from lingering on the lock screen after sign-out.
{
  const r = reconcileActivities([], ['p', 'q', 'r']);
  assert.deepEqual(r.toEnd, ['p', 'q', 'r']);
  assert.equal(r.toStart.length, 0);
  assert.equal(r.alreadyRunning.length, 0);
}

console.log('liveActivityPlan tests passed');
