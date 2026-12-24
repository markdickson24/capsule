import assert from 'node:assert/strict';
import {
  buildWidgetSnapshot,
  coverFileName,
  openModeFor,
  pickWidgetRows,
  type WidgetRow,
} from './widgetSnapshot';
import { paletteFor } from './homeCapsules';

const NOW = Date.UTC(2026, 6, 24, 12, 0);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (offset: number) => new Date(NOW + offset).toISOString();
const NONE = { counts: {}, coverFiles: {} };

function row(over: Partial<WidgetRow> = {}): WidgetRow {
  return {
    id: 'c1',
    title: '  Wedding day ',
    owner_id: 'u1',
    status: 'active',
    unlock_at: at(2 * DAY),
    unlock_mode: 'time',
    contribution_start_at: null,
    contribution_lock_at: null,
    created_at: at(-3 * DAY),
    unlocked_at: null,
    cover_key: null,
    archived_at: null,
    role: 'owner',
    ...over,
  };
}
const one = (over: Partial<WidgetRow> = {}, extras = NONE) =>
  buildWidgetSnapshot([row(over)], extras, NOW).capsules[0];
const ids = (rows: WidgetRow[]) => pickWidgetRows(rows, NOW).map(r => r.id);

// The DB calls it proximity; old rows with no mode behave as dated capsules.
assert.equal(openModeFor('proximity'), 'together');
assert.equal(openModeFor('both'), 'both');
assert.equal(openModeFor('time'), 'time');
assert.equal(openModeFor(null), 'time');

// A normal dated capsule: every key is present, the title is untouched.
assert.deepEqual(one(), {
  id: 'c1',
  title: '  Wedding day ',
  state: 'locked',
  openMode: 'time',
  opensAtMs: NOW + 2 * DAY,
  progressFromMs: NOW - 3 * DAY,
  openedAtMs: null,
  mediaCount: null,
  canContribute: true,
  addFromMs: null,
  addUntilMs: null,
  gradient: paletteFor('c1').hero,
  coverFile: null,
});
assert.equal(buildWidgetSnapshot([], NONE, NOW).version, 1);

// Counts and downloaded covers are matched by capsule id; 0 stays 0, not null.
{
  const c = one({}, { counts: { c1: 0 }, coverFiles: { c1: 'c1-abc.jpg' } });
  assert.equal(c.mediaCount, 0);
  assert.equal(c.coverFile, 'c1-abc.jpg');
}
// Blocked owner: the caller downloads nothing, so the cover_key alone shows no cover.
assert.equal(one({ cover_key: 'u1/cover.jpg' }).coverFile, null);

// Viewers can't add; contributors can.
assert.equal(one({ role: 'viewer' }).canContribute, false);
assert.equal(one({ role: 'contributor' }).canContribute, true);

// Capsule with a later start date and an earlier uploads deadline.
{
  const c = one({ contribution_start_at: at(-DAY), contribution_lock_at: at(DAY) });
  assert.equal(c.progressFromMs, NOW - DAY);
  assert.equal(c.addFromMs, NOW - DAY);
  assert.equal(c.addUntilMs, NOW + DAY);
}
// Garbage dates never become NaN (which JSON would silently turn into null).
{
  const c = one({ created_at: 'nope', contribution_start_at: 'nope', contribution_lock_at: 'nope' });
  assert.equal(c.progressFromMs, NOW);
  assert.equal(c.addFromMs, null);
  assert.equal(c.addUntilMs, null);
}

// Proximity: the placeholder unlock_at must not appear anywhere in the file.
{
  const placeholder = Date.UTC(2099, 0, 1);
  const iso = new Date(placeholder).toISOString();
  for (const status of ['active', 'unlocked']) {
    const snap = buildWidgetSnapshot([row({ unlock_mode: 'proximity', unlock_at: iso, status })], NONE, NOW);
    const json = JSON.stringify(snap);
    assert.equal(snap.capsules[0].openMode, 'together');
    assert.equal(snap.capsules[0].opensAtMs, null);
    // Opened without unlocked_at: unknown, not the placeholder.
    assert.equal(snap.capsules[0].openedAtMs, null);
    assert.ok(!json.includes(String(placeholder)) && !json.includes('2099'));
  }
}

// 'both' before its date counts down; after it, it waits for everyone and is still locked.
{
  assert.equal(one({ unlock_mode: 'both' }).opensAtMs, NOW + 2 * DAY);
  const past = one({ unlock_mode: 'both', unlock_at: at(-DAY) });
  assert.equal(past.state, 'locked');
  assert.equal(past.openMode, 'both');
  assert.equal(past.openedAtMs, null);
}

// Cron lag: the date has passed but status isn't flipped yet. Kept, and first.
assert.deepEqual(ids([row({ id: 'later' }), row({ id: 'due', unlock_at: at(-60_000) })]), ['due', 'later']);
assert.equal(one({ unlock_at: at(-60_000) }).state, 'locked');

// Opened: unlocked_at is when it opened; unlock_at stands in for old rows.
assert.equal(one({ status: 'unlocked', unlocked_at: at(-HOUR) }).openedAtMs, NOW - HOUR);
assert.equal(one({ status: 'unlocked', unlock_at: at(-DAY) }).openedAtMs, NOW - DAY);
assert.equal(one({ status: 'unlocked' }).state, 'opened');

// Archived capsules never reach the home screen.
assert.deepEqual(ids([row({ archived_at: at(-DAY) }), row({ id: 'b', status: 'unlocked', archived_at: at(-DAY) })]), []);
// A dated capsule with no readable date is dropped rather than shown as "together".
assert.deepEqual(ids([row({ unlock_at: 'nope' }), row({ id: 'b', unlock_at: null, unlock_mode: 'both' })]), []);

// A heavy user: 6 soonest dated, then 2 together, then the 2 last opened.
{
  const rows: WidgetRow[] = [];
  for (let i = 8; i >= 1; i--) rows.push(row({ id: `d${i}`, unlock_at: at(i * DAY) }));
  rows.push(row({ id: 't3', unlock_mode: 'proximity' }));
  rows.push(row({ id: 't2', unlock_mode: 'both', unlock_at: at(-DAY) }));
  rows.push(row({ id: 't1', unlock_mode: 'proximity' }));
  rows.push(row({ id: 'o-old', status: 'unlocked', unlocked_at: at(-3 * DAY) }));
  rows.push(row({ id: 'o-new', status: 'unlocked', unlocked_at: at(-HOUR) }));
  // No unlocked_at and a placeholder date: sorts as oldest, not newest.
  rows.push(row({ id: 'o-unknown', status: 'unlocked', unlock_mode: 'proximity', unlock_at: at(900 * DAY) }));
  rows.push(row({ id: 'o-mid', status: 'unlocked', unlock_at: at(-2 * DAY) }));
  assert.deepEqual(ids(rows), ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 't1', 't2', 'o-new', 'o-mid']);
}
// Same instant: the order must not flip between refreshes.
assert.deepEqual(ids([row({ id: 'b' }), row({ id: 'a' })]), ['a', 'b']);

// Cover file names are stable, change when the owner picks a new cover, and are filesystem-safe.
{
  const a = coverFileName('c1', 'u1/c1/cover-1.jpg');
  assert.equal(a, coverFileName('c1', 'u1/c1/cover-1.jpg'));
  assert.notEqual(a, coverFileName('c1', 'u1/c1/cover-2.jpg'));
  assert.match(a, /^c1-[0-9a-f]{8}\.jpg$/);
  assert.match(coverFileName('../x y', 'k'), /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/);
}

console.log('widgetSnapshot: all assertions passed');
