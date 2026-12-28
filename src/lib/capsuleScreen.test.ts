import assert from 'node:assert/strict';
import {
  chipText, createFlipQueue, dayAndTime, gridHeading, mainAction, sealedLine, sealProgress, statLabel, visibleTiles,
} from './capsuleScreen';

const base = { opened: false, canUpload: false, notStarted: false, role: 'contributor', phase: 'none' as const };

// A contributor inside the window can add.
assert.equal(mainAction({ ...base, canUpload: true }).label, 'Add photos');
// Before the start date nobody can.
assert.deepEqual(mainAction({ ...base, notStarted: true }), { kind: 'notStarted', label: 'Not started yet', disabled: true, icon: 'lock' });
// Viewers, and contributors past the contribution lock.
assert.equal(mainAction({ ...base, role: 'viewer' }).kind, 'viewOnly');
assert.equal(mainAction(base).label, 'Uploads closed');
// Opened: the awards button follows the voting phase even if uploads are still allowed.
assert.equal(mainAction({ ...base, opened: true, canUpload: true, phase: 'voting' }).label, 'Vote on awards');
// Voting open on an empty list: there is nothing to vote on yet.
assert.equal(mainAction({ ...base, opened: true, canUpload: true, phase: 'voting', noAwards: true }).label, 'Suggest an award');
assert.equal(mainAction({ ...base, opened: true, phase: 'counting' }).disabled, true);
assert.equal(mainAction({ ...base, opened: true, phase: 'winners' }).label, 'See winners');
// Opened, voting over with no awards: add while allowed. Otherwise there is
// nothing left to do; the sheet only says "No awards this time".
assert.equal(mainAction({ ...base, opened: true, canUpload: true }).kind, 'add');
assert.deepEqual(mainAction({ ...base, opened: true }), { kind: 'noAwards', label: 'No awards', disabled: true, icon: 'trophy' });

const now = new Date(2026, 11, 21, 12, 0).getTime();
const unlock = new Date(2026, 11, 27, 9, 0).toISOString();
const created = new Date(2026, 11, 9, 12, 0).toISOString();

assert.equal(dayAndTime(unlock, now), 'Sun, Dec 27 at 9:00 AM');
// Next year's unlock says so.
assert.match(dayAndTime(new Date(2027, 0, 3, 0, 5).toISOString(), now), /2027 at 12:05 AM$/);

assert.equal(chipText({ opened: false, openedAt: null, notStarted: false, surprise: true, now }), 'Locked · surprise mode');
assert.equal(chipText({ opened: false, openedAt: null, notStarted: false, surprise: false, now }), 'Locked');
assert.equal(chipText({ opened: false, openedAt: null, notStarted: true, surprise: true, now }), 'Not started yet');
assert.equal(chipText({ opened: true, openedAt: unlock, notStarted: false, surprise: true, now }), 'Opened Dec 27');
// An old proximity capsule has no real open date.
assert.equal(chipText({ opened: true, openedAt: null, notStarted: false, surprise: true, now }), 'Opened');

const line = { mode: 'time', startAt: null, createdAt: created, unlockAt: unlock, now };
assert.equal(sealedLine(line), 'Sealed 12 days · opens Sun, Dec 27 at 9:00 AM');
assert.equal(sealedLine({ ...line, createdAt: new Date(now - 3600_000).toISOString() }), 'Sealed today · opens Sun, Dec 27 at 9:00 AM');
assert.equal(sealedLine({ ...line, createdAt: new Date(now - 25 * 3600_000).toISOString() }).split(' · ')[0], 'Sealed 1 day');
// The placeholder date of a proximity capsule never shows.
assert.equal(sealedLine({ ...line, mode: 'proximity' }), 'Sealed 12 days · opens when everyone is together');
assert.match(sealedLine({ ...line, mode: 'both' }), /9:00 AM, once everyone is together$/);
// Not started: the start date instead.
assert.equal(sealedLine({ ...line, startAt: unlock }), 'Starts Sun, Dec 27 at 9:00 AM');

assert.ok(Math.abs(sealProgress({ startAt: null, createdAt: created, unlockAt: unlock, now }) - 12 / 17.875) < 0.001);
assert.equal(sealProgress({ startAt: null, createdAt: created, unlockAt: created, now }), 1);
assert.equal(sealProgress({ startAt: null, createdAt: null, unlockAt: unlock, now }), 0);

assert.deepEqual(gridHeading({ opened: false, count: 14, mine: 3 }), { title: '14 sealed so far', detail: 'You added 3' });
assert.equal(gridHeading({ opened: false, count: 1, mine: null }).title, '1 sealed so far');
assert.deepEqual(gridHeading({ opened: false, count: 0, mine: 0 }), { title: 'Nothing sealed yet', detail: 'You haven’t added any' });
assert.deepEqual(gridHeading({ opened: true, count: 4, mine: 1 }), { title: 'All memories', detail: null });
assert.deepEqual(gridHeading({ opened: true, count: 0, mine: 0 }), { title: 'No memories yet', detail: null });

assert.equal(statLabel('memories', 1), 'memory');
assert.equal(statLabel('people', 1), 'person');
assert.equal(statLabel('awards', 0), 'awards');

// 393 wide, grid at 604 on an 852 screen: only the first block shows.
assert.deepEqual([...visibleTiles(30, 393, 604, 0, 852)], [0, 1, 2]);
// Scrolled past the header, more do; nothing above the screen counts.
assert.ok(!visibleTiles(30, 393, 604, 900, 852).has(0));
assert.equal(visibleTiles(0, 393, 604, 0, 852).size, 0);

// The flip queue, with timers run by hand.
const timers: (() => void)[] = [];
const realSet = globalThis.setTimeout;
const realClear = globalThis.clearTimeout;
globalThis.setTimeout = ((fn: () => void) => { timers.push(fn); return timers.length - 1; }) as any;
globalThis.clearTimeout = ((id: number) => { if (id !== undefined) timers[id] = () => {}; }) as any;
let ran = 0;
const run = () => { while (ran < timers.length) timers[ran++](); };
const flippedOrder: number[] = [];
let done = false;
// Nine tiles with only the first six on screen.
const q = createFlipQueue(9, new Set([0, 1, 2, 3, 4, 5]), { onDone: () => { done = true; } });
for (let i = 0; i < 9; i++) q.register(i, () => flippedOrder.push(i));
assert.equal(q.waiting(0), true);
assert.equal(q.waiting(8), false); // off screen: shown straight away
q.ready(1);
assert.deepEqual(flippedOrder, []); // waits for tile 0
q.ready(0);
assert.deepEqual(flippedOrder, [0]); // one at a time
timers[timers.length - 1]();
assert.deepEqual(flippedOrder, [0, 1]);
for (const i of [2, 3, 4, 5]) q.ready(i);
ran = timers.length - 1;
run();
assert.deepEqual(flippedOrder, [0, 1, 2, 3, 4, 5]);
assert.equal(done, true);
assert.equal(q.waiting(0), false);
globalThis.setTimeout = realSet;
globalThis.clearTimeout = realClear;

console.log('capsuleScreen: all assertions passed');
