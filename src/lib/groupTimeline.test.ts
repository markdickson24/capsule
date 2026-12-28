import assert from 'node:assert/strict';
import {
  capsuleName, capsulePhase, metaLine, nextOccurrence, ownerFirst,
  timelineItems, TimelineCapsule,
} from './groupTimeline';
import type { GroupRow } from './groups';

const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const iso = (y: number, m: number, d: number, h = 12) => new Date(local(y, m, d, h)).toISOString();
const now = local(2026, 12, 22);

const group: GroupRow = {
  time_zone: null, invite_code: 'abc', member_limit: null, photo_limit: null, owner_early_look: false,
  id: 'g', name: 'Sunday Hikers', created_by: 'me', recurrence_interval: 'monthly',
  unlock_duration_hours: 672, next_capsule_at: null, last_capsule_at: null, created_at: iso(2026, 12, 22, 8),
  memberCount: 1, anchor_weekday: null, anchor_day_of_month: 3, anchor_month: null, anchor_day: null,
  anchor_hour: 12, anchor_minute: 0, recurrence_paused_at: null, reminder_lead_hours: null,
};
const capsule = (id: string, over: Partial<TimelineCapsule> = {}): TimelineCapsule => ({
  id, title: id, status: 'active', unlock_at: iso(2026, 12, 31), unlock_mode: 'time',
  unlocked_at: null, contribution_start_at: null, from_schedule: false, created_at: iso(2026, 12, 22, 9), ...over,
});

// The next monthly capsule rolls over the year end.
assert.equal(nextOccurrence(group, now)?.toISOString(), '2027-01-03T12:00:00.000Z');
// Nothing is coming for a manual or paused group.
assert.equal(nextOccurrence({ ...group, recurrence_interval: 'manual' }, now), null);
assert.equal(nextOccurrence({ ...group, recurrence_paused_at: iso(2026, 12, 1) }, now), null);
// A row without the day its interval needs never fires on the server, so no date.
assert.equal(nextOccurrence({ ...group, recurrence_interval: 'weekly' }, now), null);
assert.equal(nextOccurrence({ ...group, recurrence_interval: 'yearly' }, now), null);
// The server's own next_capsule_at wins while it is ahead; a passed one is recomputed.
assert.equal(nextOccurrence({ ...group, next_capsule_at: '2027-01-05T00:00:00.000Z' }, now)?.toISOString(), '2027-01-05T00:00:00.000Z');
assert.equal(nextOccurrence({ ...group, next_capsule_at: iso(2026, 12, 1) }, now)?.toISOString(), '2027-01-03T12:00:00.000Z');
// Wall clock in the group's zone.
assert.equal(nextOccurrence({ ...group, time_zone: 'America/New_York', anchor_hour: 20 }, now)?.toISOString(), '2027-01-04T01:00:00.000Z');

// Cron titles lose the group name; hand-typed ones stay.
assert.equal(capsuleName('Sunday Hikers — December 2026', 'Sunday Hikers'), 'December 2026');
assert.equal(capsuleName('Lake weekend', 'Sunday Hikers'), 'Lake weekend');
// Renamed group: the old prefix no longer matches.
assert.equal(capsuleName('Hikers — May 2026', 'Sunday Hikers'), 'Hikers — May 2026');
// Never blank.
assert.equal(capsuleName('Sunday Hikers — ', 'Sunday Hikers'), 'Sunday Hikers — ');
assert.equal(capsuleName('', 'Sunday Hikers'), 'Sunday Hikers');
// Scheduled capsules drop the old name too after a rename, but only up to the first dash.
assert.equal(capsuleName('Hikers — May 2026', 'Sunday Hikers', true), 'May 2026');
assert.equal(capsuleName('Owen Hall — Jan 11 – 17', 'Owen', true), 'Jan 11 – 17');
assert.equal(capsuleName('A — B — Feb 1', 'A — B', true), 'Feb 1');
assert.equal(capsuleName('Lake weekend', 'Sunday Hikers', true), 'Lake weekend');

// Not started beats proximity; an opened capsule is just opened.
assert.equal(capsulePhase(capsule('a', { contribution_start_at: iso(2027, 1, 1), unlock_mode: 'proximity' }), now), 'notStarted');
assert.equal(capsulePhase(capsule('a', { unlock_mode: 'proximity' }), now), 'together');
assert.equal(capsulePhase(capsule('a', { unlock_mode: 'both', contribution_start_at: iso(2026, 1, 1) }), now), 'locked');
// Past its date a "both" capsule only waits for people; it isn't unlocking.
assert.equal(capsulePhase(capsule('a', { unlock_mode: 'both', unlock_at: iso(2026, 1, 1) }), now), 'together');
assert.equal(capsulePhase(capsule('a', { unlock_at: iso(2026, 1, 1) }), now), 'locked');
assert.equal(capsulePhase(capsule('a', { status: 'unlocked' }), now), 'opened');

type Input = Parameters<typeof timelineItems<TimelineCapsule>>[0];
const run = (capsules: TimelineCapsule[] | null, over: Partial<GroupRow> = {}, extra: Partial<Input> = {}) =>
  timelineItems({
    capsules, group: { ...group, ...over }, now, showNudge: false, viewerJoinedAt: null,
    isOwner: false, ownerLapsed: false, ...extra,
  });
const labels = (items: ReturnType<typeof run>) => items.map(i => ('label' in i ? i.label : i.kind));
const nextAt = (y: number, m: number, d: number) => ({ next_capsule_at: iso(y, m, d) });

// A new repeating group: next, the nudge, and when it was made. No "No capsules yet".
assert.deepEqual(labels(run([], nextAt(2027, 1, 3), { showNudge: true })), ['Next · Sun, Jan 3', 'Today', 'Group made today']);
// More than 11 months out, the year is needed.
assert.equal(labels(run([], nextAt(2027, 12, 20)))[0], 'Next · Mon, Dec 20, 2027');
assert.equal(labels(run([], nextAt(2027, 11, 1)))[0], 'Next · Mon, Nov 1');
// Paused with no capsules still says so.
assert.deepEqual(labels(run([], { recurrence_paused_at: iso(2026, 12, 1) })), ['Next · paused', 'Group made today']);
// Manual with no capsules: the empty card.
assert.deepEqual(labels(run([], { recurrence_interval: 'manual', created_at: iso(2026, 12, 1) })), ['empty', 'Group made Dec 1']);
// Unknown capsules (loading or failed) never read as "none", and don't flash a Next row.
assert.deepEqual(labels(run(null, { recurrence_interval: 'manual' })), ['pending', 'Group made today']);
assert.deepEqual(labels(run(null)), ['pending', 'Group made today']);
// A group from last year carries the year.
assert.equal(labels(run([], { created_at: iso(2025, 12, 31) })).at(-1), 'Group made Dec 31, 2025');

// The collecting capsule leads and replaces the Next row.
const scheduled = (id: string, over: Partial<TimelineCapsule> = {}) => capsule(id, { from_schedule: true, ...over });
const opened = (id: string, day: number) => scheduled(id, { status: 'unlocked', unlocked_at: iso(2026, 12, day) });
const week = run([opened('a', 1), scheduled('now'), opened('b', 8), capsule('hand', { unlock_at: iso(2026, 12, 25) })], {}, { showNudge: true });
assert.deepEqual(week.map(i => i.key), ['now', 'nudge', 'hand', 'b', 'a', 'made']);
assert.deepEqual(week.flatMap(i => (i.kind === 'capsule' ? [i.collecting] : [])), [true, false, false, false]);
// Paused while one is still collecting: it stays first, then the paused row.
assert.deepEqual(run([scheduled('now')], { recurrence_paused_at: iso(2026, 12, 1) }).map(i => i.key), ['now', 'next', 'made']);
// A hand-made capsule, one past its time and a proximity one aren't collecting.
for (const over of [{ from_schedule: false }, { unlock_at: iso(2026, 12, 1) }, { unlock_mode: 'proximity' }]) {
  assert.equal(run([scheduled('x', over)])[0].kind, 'next');
}

// A lapsed owner is told instead of being promised a next one. Others can't know.
const lapsed = { isOwner: true, ownerLapsed: true };
assert.deepEqual(run([opened('a', 1)], {}, lapsed).map(i => i.kind), ['lapsed', 'capsule', 'made']);
assert.deepEqual(run([], {}, { ownerLapsed: true }).map(i => i.kind), ['next', 'made']);
assert.deepEqual(run([scheduled('now')], {}, lapsed).map(i => i.kind), ['capsule', 'made']);
assert.deepEqual(run([], { recurrence_interval: 'manual' }, lapsed).map(i => i.kind), ['empty', 'made']);
assert.deepEqual(run(null, {}, lapsed).map(i => i.kind), ['pending', 'made']);

// Joined later: older capsules exist that this person can't see.
const dorm: Partial<GroupRow> = {
  recurrence_interval: 'weekly', anchor_weekday: 0, anchor_hour: 20, time_zone: 'America/New_York',
  created_at: '2027-01-04T00:00:00.000Z',
};
const seen = [scheduled('s', { created_at: '2027-02-08T01:00:00.000Z' })];
const end = (over: Partial<GroupRow>, viewerJoinedAt: string | null, capsules = seen) =>
  labels(run(capsules, over, { viewerJoinedAt })).at(-1);
// Wed Feb 10: the week that opens Sunday Feb 14, so "of Feb 8".
assert.equal(end(dorm, '2027-02-10T17:00:00.000Z'), 'You joined the week of Feb 8');
// Twenty minutes before the opening still belongs to that week.
assert.equal(end(dorm, '2027-02-15T00:40:00.000Z'), 'You joined the week of Feb 8');
assert.equal(end({ ...dorm, recurrence_interval: 'monthly', anchor_day_of_month: 1 }, '2027-02-10T17:00:00.000Z'), 'You joined in February');
assert.equal(end({ ...dorm, recurrence_interval: 'yearly', anchor_month: 1, anchor_day: 1 }, '2027-02-10T17:00:00.000Z'), 'You joined in 2027');
// There from the start, or nothing older to hide: the usual line.
const usual = (viewerJoinedAt: string | null, capsules = seen) =>
  assert.match(end(dorm, viewerJoinedAt, capsules)!, /^Group made /);
usual('2027-01-04T10:00:00.000Z');
usual(null);
usual('2027-02-10T17:00:00.000Z', []);
usual('2027-02-10T17:00:00.000Z', [capsule('hand', { created_at: '2027-02-08T01:00:00.000Z' })]);
usual('2027-02-10T17:00:00.000Z', [...seen, scheduled('first', { created_at: '2027-01-04T00:00:00.000Z', status: 'unlocked' })]);

// Waiting capsules soonest first with proximity last, then opened newest first.
const items = run([
  capsule('old', { status: 'unlocked', unlock_at: iso(2025, 11, 5) }),
  capsule('together', { unlock_mode: 'proximity', unlock_at: iso(2000, 1, 1) }),
  capsule('later', { unlock_at: iso(2027, 2, 1) }),
  capsule('unknown', { status: 'unlocked', unlock_mode: 'proximity' }),
  capsule('soon'),
  capsule('new', { status: 'unlocked', unlocked_at: iso(2026, 12, 1), unlock_at: iso(2020, 1, 1) }),
  capsule('upcoming', { unlock_at: iso(2027, 3, 1), contribution_start_at: iso(2027, 1, 1) }),
], { recurrence_interval: 'manual' });
assert.deepEqual(items.map(i => i.key), ['soon', 'later', 'upcoming', 'together', 'new', 'old', 'unknown', 'made']);
assert.deepEqual(labels(items).slice(0, -1), [
  'Now · locked', 'Now · locked', 'Not started yet', 'Now · locked',
  'Opened Dec 1', 'Opened Nov 5, 2025', 'Opened',
]);

const sundays: GroupRow = {
  ...group, recurrence_interval: 'weekly', time_zone: 'UTC', anchor_weekday: 0, anchor_hour: 20, anchor_minute: 0,
};
assert.deepEqual(metaLine(142, sundays), { people: '142 people', schedule: 'Opens Sundays at 8 PM' });
assert.deepEqual(metaLine(1, { ...group, recurrence_interval: 'manual' }), { people: 'Just you', schedule: null });
assert.equal(metaLine(2, { ...sundays, recurrence_paused_at: iso(2026, 1, 1) }).schedule, 'Paused');

// The owner leads the faces whatever order the rows arrive in.
assert.deepEqual(
  ownerFirst([{ user_id: 'b', joined_at: '2' }, { user_id: 'a', joined_at: '1' }, { user_id: 'me', joined_at: '3' }], 'me').map(m => m.user_id),
  ['me', 'a', 'b'],
);

console.log('groupTimeline: all assertions passed');
