// Pure decisions behind the capsule screen. No react-native imports.
import { blockHeight, blockTiles, flipOrder, mosaicBlocks, MOSAIC_GAP } from './capsuleMosaic';

export type AwardsPhaseName = 'none' | 'voting' | 'counting' | 'winners';

export type MainKind =
  | 'add' | 'notStarted' | 'closed' | 'viewOnly'
  | 'vote' | 'counting' | 'winners' | 'suggest';

export type MainAction = { kind: MainKind; label: string; disabled: boolean; icon: 'camera' | 'trophy' | 'lock' };

export function mainAction(a: {
  opened: boolean;
  canUpload: boolean;
  notStarted: boolean;
  role: string | null;
  phase: AwardsPhaseName;
  /** Voting is open but nobody has suggested anything. */
  noAwards?: boolean;
}): MainAction {
  const add: MainAction = { kind: 'add', label: 'Add photos', disabled: false, icon: 'camera' };
  const suggest: MainAction = { kind: 'suggest', label: 'Suggest an award', disabled: false, icon: 'trophy' };
  if (a.opened) {
    if (a.phase === 'voting' && a.noAwards) return suggest;
    if (a.phase === 'voting') return { kind: 'vote', label: 'Vote on awards', disabled: false, icon: 'trophy' };
    if (a.phase === 'counting') return { kind: 'counting', label: 'Counting votes', disabled: true, icon: 'trophy' };
    if (a.phase === 'winners') return { kind: 'winners', label: 'See winners', disabled: false, icon: 'trophy' };
    // No awards at all: adding stays the main thing while the capsule takes
    // uploads, otherwise the button is the way into suggesting one.
    return a.canUpload ? add : suggest;
  }
  if (a.canUpload) return add;
  if (a.notStarted) return { kind: 'notStarted', label: 'Not started yet', disabled: true, icon: 'lock' };
  if (a.role === 'viewer') return { kind: 'viewOnly', label: 'View only', disabled: true, icon: 'lock' };
  return { kind: 'closed', label: 'Uploads closed', disabled: true, icon: 'lock' };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY = 24 * 60 * 60 * 1000;

/** "Sun, Dec 27 at 9:00 AM" in device-local time; the year only when it differs. */
export function dayAndTime(iso: string, now: number): string {
  const d = new Date(iso);
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : `, ${d.getFullYear()}`;
  const h = d.getHours();
  const time = `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}${year} at ${time}`;
}

export function chipText(a: {
  opened: boolean;
  openedAt: string | null;
  notStarted: boolean;
  surprise: boolean;
  now: number;
}): string {
  if (a.opened) {
    if (!a.openedAt) return 'Opened';
    const d = new Date(a.openedAt);
    const year = d.getFullYear() === new Date(a.now).getFullYear() ? '' : `, ${d.getFullYear()}`;
    return `Opened ${MONTHS[d.getMonth()]} ${d.getDate()}${year}`;
  }
  if (a.notStarted) return 'Not started yet';
  return a.surprise ? 'Locked · surprise mode' : 'Locked';
}

/** The line under the locked countdown. */
export function sealedLine(a: {
  mode: string;
  startAt: string | null;
  createdAt: string | null;
  unlockAt: string;
  now: number;
}): string {
  const start = a.startAt ? new Date(a.startAt).getTime() : NaN;
  if (start > a.now) return `Starts ${dayAndTime(a.startAt!, a.now)}`;
  const from = Number.isNaN(start) ? new Date(a.createdAt ?? '').getTime() : start;
  const days = Math.floor((a.now - from) / DAY);
  const sealed = Number.isNaN(days) ? 'Sealed' : days < 1 ? 'Sealed today' : `Sealed ${days} ${days === 1 ? 'day' : 'days'}`;
  // A proximity unlock_at is a placeholder and must never be shown.
  if (a.mode === 'proximity') return `${sealed} · opens when everyone is together`;
  if (a.mode === 'both') return `${sealed} · opens ${dayAndTime(a.unlockAt, a.now)}, once everyone is together`;
  return `${sealed} · opens ${dayAndTime(a.unlockAt, a.now)}`;
}

/** Elapsed share of the current wait (to the start, then to the unlock), 0..1. */
export function sealProgress(a: { startAt: string | null; createdAt: string | null; unlockAt: string; now: number }): number {
  const start = a.startAt ? new Date(a.startAt).getTime() : NaN;
  const created = a.createdAt ? new Date(a.createdAt).getTime() : NaN;
  const prestart = start > a.now;
  const from = prestart || Number.isNaN(start) ? created : start;
  const to = prestart ? start : new Date(a.unlockAt).getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  if (to <= from) return a.now >= to ? 1 : 0;
  return Math.min(1, Math.max(0, (a.now - from) / (to - from)));
}

export function gridHeading(a: { opened: boolean; count: number; mine: number | null }): { title: string; detail: string | null } {
  if (a.opened) {
    return { title: a.count === 0 ? 'No memories yet' : 'All memories', detail: a.count === 0 ? null : 'Newest' };
  }
  return {
    title: a.count === 0 ? 'Nothing sealed yet' : `${a.count} sealed so far`,
    detail: a.mine === null ? null : a.mine === 0 ? 'You haven’t added any' : `You added ${a.mine}`,
  };
}

export const statLabel = (stat: 'memories' | 'people' | 'awards', n: number) =>
  n !== 1 ? stat : stat === 'memories' ? 'memory' : stat === 'people' ? 'person' : 'award';

/** Indices of the tiles on screen, given where the grid starts in the list. */
export function visibleTiles(total: number, width: number, gridTop: number, scrollY: number, viewport: number): Set<number> {
  const out = new Set<number>();
  let top = gridTop;
  for (const block of mosaicBlocks(total)) {
    for (const t of blockTiles(block, width)) {
      if (top + t.y < scrollY + viewport && top + t.y + t.size > scrollY) out.add(t.index);
    }
    top += blockHeight(block, width) + MOSAIC_GAP;
    if (top >= scrollY + viewport) break;
  }
  return out;
}

export type FlipQueue = {
  /** This tile starts covered and waits to be flipped. */
  waiting(index: number): boolean;
  /** Called once per tile: how to flip it. Returns an unsubscribe. */
  register(index: number, flip: () => void): () => void;
  /** The tile's image has loaded (or failed, or it has none). */
  ready(index: number): void;
  cancel(): void;
};

/**
 * The reveal: visible tiles flip one at a time in flipOrder, each only once its
 * image is ready. A tile that never gets ready is flipped after `patience`, so
 * one dead download can't hold back the rest.
 */
export function createFlipQueue(total: number, visible: Set<number>, {
  stagger = 45, patience = 2500, onDone,
}: { stagger?: number; patience?: number; onDone?: () => void } = {}): FlipQueue {
  const order = flipOrder(total).filter(i => visible.has(i));
  const ready = new Set<number>();
  const flipped = new Set<number>();
  const flips = new Map<number, () => void>();
  let next = 0;
  let busy = false;
  let dead = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let patienceTimer: ReturnType<typeof setTimeout> | null = null;

  function flipNext() {
    if (patienceTimer) clearTimeout(patienceTimer);
    patienceTimer = null;
    const i = order[next];
    next += 1;
    flipped.add(i);
    flips.get(i)?.();
    busy = true;
    timer = setTimeout(() => { busy = false; pump(); }, stagger);
  }

  function pump() {
    if (dead || busy) return;
    if (next >= order.length) { dead = true; onDone?.(); return; }
    if (ready.has(order[next])) { flipNext(); return; }
    if (!patienceTimer) patienceTimer = setTimeout(() => { patienceTimer = null; if (!dead) flipNext(); }, patience);
  }

  pump();

  return {
    waiting: i => !flipped.has(i) && order.includes(i),
    register(i, flip) {
      flips.set(i, flip);
      return () => { if (flips.get(i) === flip) flips.delete(i); };
    },
    ready(i) { ready.add(i); pump(); },
    cancel() {
      dead = true;
      if (timer) clearTimeout(timer);
      if (patienceTimer) clearTimeout(patienceTimer);
    },
  };
}
