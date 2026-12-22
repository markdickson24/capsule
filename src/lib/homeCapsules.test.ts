// Run with: npx tsx src/lib/homeCapsules.test.ts
import assert from 'node:assert/strict';
import {
  paletteFor, toHomeCapsule, timeParts, heroUnits, ringStatus, ringProgress, rowSubtitle,
  heroDateLine, trayOrder, heroList, sortCapsules, inviteFrom, HomeRow,
} from './homeCapsules';

// Local-time constructor keeps date labels identical in every timezone.
const NOW = new Date(2026, 11, 10, 12, 0, 0).getTime();
const S = 1000, M = 60 * S, H = 60 * M, D = 24 * H;
const at = (offset: number) => new Date(NOW + offset).toISOString();
const none = { mediaCount: null, cover: null };

const row = (over: Partial<HomeRow> = {}): HomeRow => ({
  id: 'c1', owner_id: 'u1', title: 'Trip', description: null, status: 'active',
  unlock_at: at(12 * D), unlock_mode: 'time', contribution_start_at: null,
  contribution_lock_at: null, created_at: at(-4 * D), unlocked_at: null,
  owner_preview_locked: false, cover_key: null, archived_at: null, role: 'owner', owner: null,
  capsule_members: [], ...over,
});
const cap = (over: Partial<HomeRow> = {}) => toHomeCapsule(row(over), none, NOW);
const left = (offset: number) => cap({ unlock_at: at(offset) });

// The same capsule keeps its colour across launches; all 8 palettes are reachable.
assert.deepEqual(paletteFor('abc'), paletteFor('abc'));
const seen = new Set(Array.from({ length: 200 }, (_, i) => paletteFor(`capsule-${i}`).tile.join()));
assert.equal(seen.size, 8);
assert.ok(seen.has('#FC6A5B,#7B3FE4') && seen.has('#0E7C66,#0B2E4F') && seen.has('#F2B84B,#E2553F'));

// Phases: unlocked wins over everything; a future start beats proximity.
assert.equal(cap({ status: 'unlocked', contribution_start_at: at(D) }).phase, 'opened');
assert.equal(cap({ unlock_mode: 'proximity', contribution_start_at: at(D) }).phase, 'upcoming');
assert.equal(cap({ unlock_mode: 'proximity' }).phase, 'together');
assert.equal(cap({ unlock_mode: 'both' }).phase, 'countdown');
assert.equal(cap({ contribution_start_at: at(0) }).phase, 'countdown'); // started this instant
assert.equal(cap({ contribution_start_at: at(D) }).targetAt, at(D));
assert.equal(cap().targetAt, at(12 * D));
assert.equal(cap({ unlock_mode: 'proximity' }).targetAt, null);
assert.equal(cap({ status: 'unlocked' }).targetAt, null);
assert.equal(cap().progressFrom, at(-4 * D));
assert.equal(cap({ contribution_start_at: at(-D) }).progressFrom, at(-D));
assert.equal(cap({ status: 'unlocked', unlocked_at: at(-H), unlock_at: at(-D) }).openedAt, at(-H));
assert.equal(cap({ status: 'unlocked', unlock_at: at(-D) }).openedAt, at(-D));
assert.equal(cap({ status: 'unlocked', unlock_mode: 'proximity' }).openedAt, null); // placeholder date
assert.equal(cap().openedAt, null);

// "Add photos" mirrors the media INSERT policy.
assert.equal(cap().canAdd, true);
assert.equal(cap({ role: 'contributor' }).canAdd, true);
assert.equal(cap({ role: 'viewer' }).canAdd, false);
assert.equal(cap({ contribution_lock_at: at(0) }).canAdd, false); // closed exactly now, owner too
assert.equal(cap({ contribution_lock_at: at(S) }).canAdd, true);
assert.equal(cap({ contribution_start_at: at(S) }).canAdd, false);
assert.equal(cap({ status: 'unlocked' }).canAdd, false);

// Pending invitees are not in the avatar stack; order doesn't depend on query order.
const member = (id: string, joined: string | null) => ({ joined_at: joined, user: { id, display_name: id, avatar_url: null } });
const members = [member('late', at(-D)), member('pending', null), member('early', at(-2 * D))];
assert.deepEqual(cap({ capsule_members: members }).members.map(m => m.id), ['early', 'late']);
assert.deepEqual(cap({ capsule_members: [...members].reverse() }).members.map(m => m.id), ['early', 'late']);

// Counts belong to locked capsules, covers to opened ones.
const extras = { mediaCount: 86, cover: { url: 'https://x', cacheKey: 'k' } };
assert.equal(toHomeCapsule(row(), extras, NOW).mediaCount, 86);
assert.equal(toHomeCapsule(row(), extras, NOW).cover, null);
assert.equal(toHomeCapsule(row({ status: 'unlocked' }), extras, NOW).cover?.cacheKey, 'k');
assert.equal(toHomeCapsule(row({ status: 'unlocked' }), extras, NOW).mediaCount, null);

// The owner's cover shows while locked, and beats the first photo once opened.
const ownerCover = { url: 'https://o', cacheKey: 'c1/cover/a.jpg' };
assert.equal(toHomeCapsule(row(), { ...extras, ownerCover }, NOW).cover, ownerCover);
assert.equal(toHomeCapsule(row({ status: 'unlocked' }), { ...extras, ownerCover }, NOW).cover, ownerCover);
// Not signed yet (or signing failed): locked falls back to colours, opened to the photo.
assert.equal(toHomeCapsule(row(), { ...extras, ownerCover: null }, NOW).cover, null);
assert.equal(toHomeCapsule(row({ status: 'unlocked' }), { ...extras, ownerCover: null }, NOW).cover?.cacheKey, 'k');

// Countdown maths clamps past and invalid targets to zero.
assert.deepEqual(timeParts(at(D + 2 * H + 3 * M + 4 * S), NOW), { totalMs: D + 2 * H + 3 * M + 4 * S, days: 1, hours: 2, minutes: 3, seconds: 4 });
assert.equal(timeParts(at(-D), NOW).totalMs, 0);
assert.equal(timeParts(null, NOW).totalMs, 0);
assert.equal(timeParts('nonsense', NOW).days, 0);

// Hero numerals switch to seconds inside the last day.
assert.deepEqual(heroUnits(at(2 * D + 5 * H + 9 * M), NOW), [{ value: '02', unit: 'days' }, { value: '05', unit: 'hrs' }, { value: '09', unit: 'min' }]);
assert.deepEqual(heroUnits(at(D), NOW).map(u => u.unit), ['day', 'hrs', 'min']);
assert.deepEqual(heroUnits(at(D - S), NOW), [{ value: '23', unit: 'hrs' }, { value: '59', unit: 'min' }, { value: '59', unit: 'sec' }]);
assert.equal(heroUnits(at(H), NOW)[0].unit, 'hr');
assert.deepEqual(heroUnits(at(0), NOW), []);
assert.deepEqual(heroUnits(at(-S), NOW), []);

// Ring labels at each boundary.
assert.deepEqual(ringStatus(left(10 * D), NOW), { label: '10d', urgent: false });
assert.deepEqual(ringStatus(left(10 * D - S), NOW), { label: '9d 23h', urgent: false });
assert.deepEqual(ringStatus(left(3 * D), NOW), { label: '3d 0h', urgent: true });
assert.equal(ringStatus(left(3 * D + S), NOW).urgent, false);
assert.equal(ringStatus(left(2 * D + 4 * H), NOW).label, '2d 4h');
assert.equal(ringStatus(left(D), NOW).label, '1d 0h');
assert.equal(ringStatus(left(4 * H + 12 * M), NOW).label, '4h 12m');
assert.equal(ringStatus(left(H), NOW).label, '1h 0m');
assert.equal(ringStatus(left(12 * M), NOW).label, '12m');
assert.equal(ringStatus(left(30 * S), NOW).label, '<1m');
assert.deepEqual(ringStatus(left(0), NOW), { label: 'Unlocking…', urgent: true });
assert.equal(ringStatus(cap({ contribution_start_at: at(3 * D + H) }), NOW).label, 'Starts 3d');
assert.equal(ringStatus(cap({ contribution_start_at: at(4 * H) }), NOW).label, 'Starts 4h');
assert.equal(ringStatus(cap({ contribution_start_at: at(12 * M) }), NOW).label, 'Starts 12m');
// A capsule built before its start passed, re-labelled after it.
assert.equal(ringStatus(cap({ contribution_start_at: at(S) }), NOW + 2 * S).label, 'Starting…');
assert.equal(ringStatus(cap({ unlock_mode: 'proximity' }), NOW).label, 'Together');
assert.equal(ringStatus(cap({ status: 'unlocked' }), NOW).label, 'Opened');

// Ring arc, including ranges that make no sense.
assert.equal(ringProgress(cap(), NOW), 0.25);
assert.equal(ringProgress(left(-S), NOW), 1);
assert.equal(ringProgress(cap({ created_at: at(D) }), NOW), 0); // device clock behind the server
assert.equal(ringProgress(cap({ created_at: at(20 * D) }), NOW), 0); // from after target
assert.equal(ringProgress(cap({ created_at: at(-D), unlock_at: at(-2 * D) }), NOW), 1);
assert.equal(ringProgress(cap({ created_at: 'bad' }), NOW), 0);
assert.equal(ringProgress(cap({ unlock_mode: 'proximity' }), NOW), 1);
assert.equal(ringProgress(cap({ status: 'unlocked' }), NOW), 1);
assert.equal(ringProgress(cap({ contribution_start_at: at(D) }), NOW), 0);

// Row subtitles.
assert.equal(rowSubtitle(cap(), NOW), 'Unlocks in 12 days');
assert.equal(rowSubtitle(left(D), NOW), 'Unlocks in 1 day');
assert.equal(rowSubtitle(left(4 * H + M), NOW), 'Unlocks in 4 hours');
assert.equal(rowSubtitle(left(H), NOW), 'Unlocks in 1 hour');
assert.equal(rowSubtitle(left(12 * M), NOW), 'Unlocks in 12 minutes');
assert.equal(rowSubtitle(left(S), NOW), 'Unlocks in 1 minute');
assert.equal(rowSubtitle(left(0), NOW), 'Unlocking…');
assert.equal(rowSubtitle(cap({ contribution_start_at: at(3 * D) }), NOW), 'Starts in 3 days');
assert.equal(rowSubtitle(cap({ status: 'unlocked', unlocked_at: new Date(2026, 10, 23, 12).toISOString() }), NOW), 'Opened Nov 23');
assert.equal(rowSubtitle(cap({ status: 'unlocked', unlocked_at: new Date(2025, 10, 23, 12).toISOString() }), NOW), 'Opened Nov 23, 2025');
assert.equal(rowSubtitle(cap({ status: 'unlocked', unlock_mode: 'proximity' }), NOW), 'Opened');

// Hero date line.
const sat = new Date(2026, 11, 19, 19, 0).toISOString();
assert.equal(heroDateLine(cap({ unlock_at: sat, owner_preview_locked: true }), NOW), 'Sat, Dec 19 · 7:00 PM · Surprise mode');
assert.equal(heroDateLine(cap({ unlock_at: sat }), NOW), 'Sat, Dec 19 · 7:00 PM');
assert.equal(heroDateLine(cap({ unlock_at: new Date(2027, 0, 1, 0, 5).toISOString() }), NOW), 'Fri, Jan 1, 2027 · 12:05 AM');
assert.equal(heroDateLine(cap({ unlock_mode: 'proximity', owner_preview_locked: true }), NOW), 'Surprise mode');
assert.equal(heroDateLine(cap({ status: 'unlocked' }), NOW), null);

// A proximity capsule's placeholder unlock_at never reaches any label.
const prox = cap({ unlock_mode: 'proximity', unlock_at: at(2 * D) });
assert.equal(heroDateLine(prox, NOW), null);
assert.equal(rowSubtitle(prox, NOW), "Opens when you're together");
assert.deepEqual(ringStatus(prox, NOW), { label: 'Together', urgent: false });
assert.deepEqual(heroUnits(prox.targetAt, NOW), []);

// Ordering: soonest date (start date for upcoming), together, then newest opened.
const named = (id: string, over: Partial<HomeRow>) => cap({ id, ...over });
const opened = Array.from({ length: 12 }, (_, i) =>
  named(`o${String(i).padStart(2, '0')}`, { status: 'unlocked', unlocked_at: at(-(i + 1) * D), created_at: at(-30 * D) }));
const list = [
  ...opened,
  named('tog', { unlock_mode: 'proximity', created_at: at(-D) }),
  named('b', { unlock_at: at(5 * D), created_at: at(-3 * D) }),
  named('a', { unlock_at: at(5 * D), created_at: at(-3 * D) }),
  named('up', { contribution_start_at: at(D), unlock_at: at(40 * D), created_at: at(-2 * D) }),
  named('far', { unlock_at: at(20 * D), created_at: at(-10 * D) }),
  named('mid', { unlock_at: at(8 * D), created_at: at(-20 * D) }),
  named('late', { unlock_at: at(30 * D), created_at: at(-20 * D) }),
];
const ids = (l: { id: string }[]) => l.map(c => c.id);
assert.deepEqual(ids(trayOrder(list, NOW)).slice(0, 7), ['up', 'a', 'b', 'mid', 'far', 'late', 'tog']);
assert.equal(trayOrder(list, NOW).length, 17); // 7 locked + 10 opened
assert.equal(ids(trayOrder(list, NOW)).at(-1), 'o09');
assert.deepEqual(ids(heroList(list, NOW)), ['up', 'a', 'b', 'mid', 'far']);
assert.deepEqual(heroList(opened, NOW), []);
assert.deepEqual(ids(sortCapsules(list, 'soonest')).slice(5, 9), ['late', 'tog', 'o00', 'o01']);
assert.equal(sortCapsules(list, 'soonest').length, list.length);
assert.deepEqual(ids(sortCapsules(list, 'newest')).slice(0, 4), ['tog', 'up', 'a', 'b']);
assert.equal(list[0].id, 'o00'); // inputs are not mutated

// Invite tile: owner's full name, with a fallback.
const invite = (name: string | null) => inviteFrom({ capsule_id: 'c', capsules: { id: 'c', title: 'T', owner: { id: 'u', display_name: name } } });
assert.deepEqual(invite('Sam Lee'), { capsuleId: 'c', title: 'T', ownerName: 'Sam Lee' });
assert.equal(invite(null).ownerName, 'Someone');
assert.equal(invite('  ').ownerName, 'Someone');
assert.equal(inviteFrom({ capsule_id: 'c', capsules: { id: 'c', title: 'T', owner: null } }).ownerName, 'Someone');

console.log('homeCapsules: all assertions passed');
