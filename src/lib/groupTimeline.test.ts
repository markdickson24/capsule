import assert from 'node:assert/strict';
import {
  capsuleName, capsulePhase, metaLine, nextCapsuleName, nextOccurrence, ownerFirst,
  timelineItems, TimelineCapsule,
} from './groupTimeline';
import type { GroupRow } from './groups';

const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const iso = (y: number, m: number, d: number, h = 12) => new Date(local(y, m, d, h)).toISOString();
const now = local(2026, 12, 22);

const group: GroupRow = {
  id: 'g', name: 'Sunday Hikers', created_by: 'me', recurrence_interval: 'monthly',
  unlock_duration_hours: 672, next_capsule_at: null, last_capsule_at: null, created_at: iso(2026, 12, 22, 8),
  memberCount: 1, anchor_weekday: null, anchor_day_of_month: 3, anchor_month: null, anchor_day: null,
  anchor_hour: 12, anchor_minute: 0, recurrence_paused_at: null, reminder_lead_hours: null,
};
const capsule = (id: string, over: Partial<TimelineCapsule> = {}): TimelineCapsule => ({
  id, title: id, status: 'active', unlock_at: iso(2026, 12, 31), unlock_mode: 'time',
  unlocked_at: null, contribution_start_at: null, ...over,
});

// The next monthly capsule rolls over the year end.
assert.equal(nextOccurrence(group, now)?.toISOString(), '2027-01-03T12:00:00.000Z');
// Nothing is coming for a manual or paused group.
assert.equal(nextOccurrence({ ...group, recurrence_interval: 'manual' }, now), null);
assert.equal(nextOccurrence({ ...group, recurrence_paused_at: iso(2026, 12, 1) }, now), null);
// A weekly group made before weekly anchors has no weekday: seeded, not a crash.
assert.ok(nextOccurrence({ ...group, recurrence_interval: 'weekly' }, now));
assert.ok(nextOccurrence({ ...group, recurrence_interval: 'yearly' }, now));

// Cron titles lose the group name; hand-typed ones stay.
assert.equal(capsuleName('Sunday Hikers — December 2026', 'Sunday Hikers'), 'December 2026');
assert.equal(capsuleName('Lake weekend', 'Sunday Hikers'), 'Lake weekend');
// Renamed group: the old prefix no longer matches.
assert.equal(capsuleName('Hikers — May 2026', 'Sunday Hikers'), 'Hikers — May 2026');
// Never blank.
assert.equal(capsuleName('Sunday Hikers — ', 'Sunday Hikers'), 'Sunday Hikers — ');
assert.equal(capsuleName('', 'Sunday Hikers'), 'Sunday Hikers');

// Named in UTC, as the server will: late on Dec 31 UTC is still December.
assert.equal(nextCapsuleName(new Date('2026-12-31T23:30:00Z'), 'monthly'), 'December 2026');
assert.equal(nextCapsuleName(new Date('2027-01-01T00:30:00Z'), 'yearly'), 'January 2027');
assert.equal(nextCapsuleName(new Date('2027-01-03T12:00:00Z'), 'weekly'), 'January 3, 2027');

// Not started beats proximity; an opened capsule is just opened.
assert.equal(capsulePhase(capsule('a', { contribution_start_at: iso(2027, 1, 1), unlock_mode: 'proximity' }), now), 'notStarted');
assert.equal(capsulePhase(capsule('a', { unlock_mode: 'proximity' }), now), 'together');
assert.equal(capsulePhase(capsule('a', { unlock_mode: 'both', contribution_start_at: iso(2026, 1, 1) }), now), 'locked');
assert.equal(capsulePhase(capsule('a', { status: 'unlocked' }), now), 'opened');

const run = (capsules: TimelineCapsule[] | null, over: Partial<GroupRow> = {}, showNudge = false, date: Date | null = new Date(local(2027, 1, 3))) =>
  timelineItems({ capsules, group: { ...group, ...over }, nextDate: date, now, showNudge });
const labels = (items: ReturnType<typeof run>) => items.map(i => ('label' in i ? i.label : i.kind));

// A new repeating group: next, the nudge, and when it was made. No "No capsules yet".
assert.deepEqual(labels(run([], {}, true)), ['Next · Sun, Jan 3', 'Today', 'Group made today']);
// More than 11 months out, the year is needed.
assert.equal(labels(run([], {}, false, new Date(local(2027, 12, 20))))[0], 'Next · Mon, Dec 20, 2027');
assert.equal(labels(run([], {}, false, new Date(local(2027, 11, 1))))[0], 'Next · Mon, Nov 1');
// Paused with no capsules still says so.
assert.deepEqual(labels(run([], { recurrence_paused_at: iso(2026, 12, 1) }, false, null)), ['Next · paused', 'Group made today']);
// Manual with no capsules: the empty card.
assert.deepEqual(labels(run([], { recurrence_interval: 'manual', created_at: iso(2026, 12, 1) }, false, null)), ['empty', 'Group made Dec 1']);
// Unknown capsules (loading or failed) never read as "none".
assert.deepEqual(labels(run(null, { recurrence_interval: 'manual' }, false, null)), ['pending', 'Group made today']);
// A group from last year carries the year.
assert.equal(labels(run([], { created_at: iso(2025, 12, 31) })).at(-1), 'Group made Dec 31, 2025');

// Waiting capsules soonest first with proximity last, then opened newest first.
const items = run([
  capsule('old', { status: 'unlocked', unlock_at: iso(2025, 11, 5) }),
  capsule('together', { unlock_mode: 'proximity', unlock_at: iso(2000, 1, 1) }),
  capsule('later', { unlock_at: iso(2027, 2, 1) }),
  capsule('unknown', { status: 'unlocked', unlock_mode: 'proximity' }),
  capsule('soon'),
  capsule('new', { status: 'unlocked', unlocked_at: iso(2026, 12, 1), unlock_at: iso(2020, 1, 1) }),
  capsule('upcoming', { unlock_at: iso(2027, 3, 1), contribution_start_at: iso(2027, 1, 1) }),
], { recurrence_interval: 'manual' }, false, null);
assert.deepEqual(items.map(i => i.key), ['soon', 'later', 'upcoming', 'together', 'new', 'old', 'unknown', 'made']);
assert.deepEqual(labels(items).slice(0, -1), [
  'Now · locked', 'Now · locked', 'Not started yet', 'Now · locked',
  'Opened Dec 1', 'Opened Nov 5, 2025', 'Opened',
]);

assert.deepEqual(metaLine(6, group), { people: '6 people', schedule: 'Repeats monthly' });
assert.deepEqual(metaLine(1, { ...group, recurrence_interval: 'manual' }), { people: 'Just you', schedule: null });
assert.equal(metaLine(2, { ...group, recurrence_paused_at: iso(2026, 1, 1) }).schedule, 'Paused');

// The owner leads the faces whatever order the rows arrive in.
assert.deepEqual(
  ownerFirst([{ user_id: 'b', joined_at: '2' }, { user_id: 'a', joined_at: '1' }, { user_id: 'me', joined_at: '3' }], 'me').map(m => m.user_id),
  ['me', 'a', 'b'],
);

console.log('groupTimeline: all assertions passed');
