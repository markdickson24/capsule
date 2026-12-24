// Pure Home screen logic (see docs/superpowers/specs/2026-12-21-home-redesign-design.md).
// No react-native imports: tested by homeCapsules.test.ts under plain tsx.
import type { CapsulePalette, HomeCapsule, HomeInvite, HomeMember, HomePhase } from './homeTypes';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RECENT_OPENED = 10;
const HERO_MAX = 5;

/** A capsule plus the creation date the "Newest" sort needs. */
export type HomeCapsuleFull = HomeCapsule & { createdAt: string };

export type HomeSort = 'newest' | 'soonest';

/** One capsule as useHomeCapsules loads it (`role` and `archived_at` come from my member row). */
export type HomeRow = {
  id: string;
  owner_id: string;
  title: string;
  description: string | null;
  status: string;
  unlock_at: string;
  unlock_mode: string;
  contribution_start_at: string | null;
  contribution_lock_at: string | null;
  created_at: string;
  unlocked_at: string | null;
  owner_preview_locked: boolean;
  /** The owner's chosen cover, in storage. */
  cover_key: string | null;
  archived_at: string | null;
  role: string;
  owner: { subscription_tier: string | null } | null;
  capsule_members: {
    joined_at: string | null;
    user: { id: string; display_name: string | null; avatar_url: string | null } | null;
  }[] | null;
};

export type HomeInviteRow = {
  capsule_id: string;
  capsules: {
    id: string;
    title: string;
    owner_id?: string;
    owner: { id: string; display_name: string | null } | null;
  } | null;
};

export type TimeParts = { totalMs: number; days: number; hours: number; minutes: number; seconds: number };
export type HeroUnit = { value: string; unit: string };

// `hero` starts stay mid-to-deep: white text sits on the bare upper-left stop.
const PALETTES: CapsulePalette[] = [
  { hero: ['#FC6A5B', '#B4377F', '#3A1E7A'], tile: ['#FC6A5B', '#7B3FE4'] },
  { hero: ['#0E7C66', '#0B4A5A', '#0B1F3F'], tile: ['#0E7C66', '#0B2E4F'] },
  { hero: ['#D98A24', '#B8433A', '#4A1430'], tile: ['#F2B84B', '#E2553F'] },
  { hero: ['#3D6BF2', '#4B2FB3', '#1B1145'], tile: ['#4F8CFF', '#4B2FB3'] },
  { hero: ['#C2367A', '#7A1F8C', '#241047'], tile: ['#F0569B', '#7A1F8C'] },
  { hero: ['#1C8FB0', '#1F4E9E', '#121A4A'], tile: ['#2BC0D6', '#1F4E9E'] },
  { hero: ['#4C8C2F', '#146152', '#082A33'], tile: ['#8CC63F', '#146152'] },
  { hero: ['#D2453F', '#8E1F45', '#2B0B2E'], tile: ['#FF7A59', '#8E1F45'] },
];

/** The blue a group wears before it has an id to pick a colour from. */
export const NEW_GROUP_PALETTE = PALETTES[3];

/** Stable colour per capsule (FNV-1a over the id). */
export function paletteFor(id: string): CapsulePalette {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  }
  return PALETTES[h % PALETTES.length];
}

/** Epoch ms, or NaN for null / unparseable. */
function ms(iso: string | null | undefined): number {
  return iso ? new Date(iso).getTime() : NaN;
}

function joinedMembers(row: HomeRow): HomeMember[] {
  return (row.capsule_members ?? [])
    .filter(m => !!m.joined_at && !!m.user)
    // Stable stack order: earliest joiner first, id as tie-break.
    .sort((a, b) => (ms(a.joined_at) - ms(b.joined_at)) || a.user!.id.localeCompare(b.user!.id))
    .map(m => ({ id: m.user!.id, name: m.user!.display_name?.trim() || 'Someone', avatarUrl: m.user!.avatar_url }));
}

export function toHomeCapsule(
  row: HomeRow,
  /** `cover` is the newest photo, `ownerCover` the signed `cover_key`. */
  extras: { mediaCount: number | null; cover: HomeCapsule['cover']; ownerCover?: HomeCapsule['cover'] },
  now: number,
): HomeCapsuleFull {
  const opened = row.status === 'unlocked';
  const startsLater = ms(row.contribution_start_at) > now;
  const phase: HomePhase = opened ? 'opened'
    : startsLater ? 'upcoming'
    : row.unlock_mode === 'proximity' ? 'together'
    : 'countdown';
  const lockMs = ms(row.contribution_lock_at);
  return {
    id: row.id,
    title: row.title,
    phase,
    targetAt: phase === 'upcoming' ? row.contribution_start_at : phase === 'countdown' ? row.unlock_at : null,
    progressFrom: row.contribution_start_at ?? row.created_at,
    createdAt: row.created_at,
    members: joinedMembers(row),
    palette: paletteFor(row.id),
    surpriseMode: !!row.owner_preview_locked,
    // Mirrors the "Contributors can upload media" INSERT policy
    // (20260716120000_capsule_start_date.sql): owner/contributor, inside the window.
    canAdd: !opened && !startsLater && !(lockMs <= now) && (row.role === 'owner' || row.role === 'contributor'),
    ownerIsPro: row.owner?.subscription_tier === 'pro',
    // A locked capsule never gets a member's photo, only the owner's cover.
    cover: extras.ownerCover ?? (opened ? extras.cover : null),
    mediaCount: opened ? null : extras.mediaCount,
    // A proximity unlock_at is a placeholder, so it is never shown as the open date.
    openedAt: opened ? row.unlocked_at ?? (row.unlock_mode === 'proximity' ? null : row.unlock_at) : null,
  };
}

export function timeParts(targetIso: string | null, now: number): TimeParts {
  const diff = ms(targetIso) - now;
  const totalMs = diff > 0 ? diff : 0;
  return {
    totalMs,
    days: Math.floor(totalMs / DAY),
    hours: Math.floor((totalMs % DAY) / HOUR),
    minutes: Math.floor((totalMs % HOUR) / MINUTE),
    seconds: Math.floor((totalMs % MINUTE) / 1000),
  };
}

/** The hero numerals: days/hrs/min, or hrs/min/sec inside the last day. Empty at zero. */
export function heroUnits(targetIso: string | null, now: number): HeroUnit[] {
  const t = timeParts(targetIso, now);
  if (t.totalMs <= 0) return [];
  const unit = (n: number, one: string, many: string): HeroUnit => ({
    value: String(n).padStart(2, '0'),
    unit: n === 1 ? one : many,
  });
  const hrs = unit(t.hours, 'hr', 'hrs');
  const min = unit(t.minutes, 'min', 'min');
  return t.days >= 1
    ? [unit(t.days, 'day', 'days'), hrs, min]
    : [hrs, min, unit(t.seconds, 'sec', 'sec')];
}

export function ringStatus(c: HomeCapsule, now: number): { label: string; urgent: boolean } {
  if (c.phase === 'together') return { label: 'Together', urgent: false };
  if (c.phase === 'opened') return { label: 'Opened', urgent: false };
  const t = timeParts(c.targetAt, now);
  if (c.phase === 'upcoming') {
    const label = t.totalMs < MINUTE ? 'Starting…'
      : t.days >= 1 ? `Starts ${t.days}d`
      : t.hours >= 1 ? `Starts ${t.hours}h`
      : `Starts ${t.minutes}m`;
    return { label, urgent: false };
  }
  const label = t.totalMs <= 0 ? 'Unlocking…'
    : t.totalMs < MINUTE ? '<1m'
    : t.totalMs < HOUR ? `${t.minutes}m`
    : t.days < 1 ? `${t.hours}h ${t.minutes}m`
    : t.days < 10 ? `${t.days}d ${t.hours}h`
    : `${t.days}d`;
  return { label, urgent: t.totalMs <= 3 * DAY };
}

/** Elapsed share of the wait, 0..1. */
export function ringProgress(c: HomeCapsule, now: number): number {
  if (c.phase === 'together' || c.phase === 'opened') return 1;
  if (c.phase === 'upcoming') return 0;
  const from = ms(c.progressFrom);
  const to = ms(c.targetAt);
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  if (from >= to) return now >= to ? 1 : 0;
  return Math.min(1, Math.max(0, (now - from) / (to - from)));
}

/** "12 days" / "1 hour"; whole units, rounded down, never "0 minutes". */
function longDuration(t: TimeParts): string {
  const [n, unit] = t.days >= 1 ? [t.days, 'day']
    : t.hours >= 1 ? [t.hours, 'hour']
    : [Math.max(1, t.minutes), 'minute'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function rowSubtitle(c: HomeCapsule, now: number): string {
  if (c.phase === 'together') return "Opens when you're together";
  if (c.phase === 'opened') {
    const at = ms(c.openedAt);
    if (Number.isNaN(at)) return 'Opened';
    const d = new Date(at);
    const year = d.getFullYear() === new Date(now).getFullYear() ? '' : `, ${d.getFullYear()}`;
    return `Opened ${MONTHS[d.getMonth()]} ${d.getDate()}${year}`;
  }
  const t = timeParts(c.targetAt, now);
  if (c.phase === 'upcoming') return t.totalMs <= 0 ? 'Starting…' : `Starts in ${longDuration(t)}`;
  return t.totalMs <= 0 ? 'Unlocking…' : `Unlocks in ${longDuration(t)}`;
}

/** "Sat, Dec 21 · 7:00 PM · Surprise mode" in device-local time. */
export function heroDateLine(c: HomeCapsule, now: number): string | null {
  if (c.phase === 'opened') return null;
  const surprise = c.surpriseMode ? 'Surprise mode' : null;
  const at = ms(c.targetAt); // null for together, so its placeholder date can't leak
  if (Number.isNaN(at)) return surprise;
  const d = new Date(at);
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : `, ${d.getFullYear()}`;
  const h = d.getHours();
  const time = `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  const date = `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}${year}`;
  return [date, time, surprise].filter(Boolean).join(' · ');
}

/** Dated locked capsules first, then together, then opened. */
function group(c: HomeCapsule): number {
  return c.phase === 'opened' ? 2 : c.phase === 'together' ? 1 : 0;
}

function bySoonest(a: HomeCapsule, b: HomeCapsule): number {
  const g = group(a) - group(b);
  if (g) return g;
  if (group(a) === 0) {
    const d = (ms(a.targetAt) || Infinity) - (ms(b.targetAt) || Infinity);
    if (d) return d;
  } else if (group(a) === 2) {
    const d = (ms(b.openedAt) || 0) - (ms(a.openedAt) || 0);
    if (d) return d;
  }
  return a.id.localeCompare(b.id);
}

/** Status tray order: soonest date, together, then the most recently opened. */
export function trayOrder<T extends HomeCapsule>(list: T[], _now: number): T[] {
  const sorted = [...list].sort(bySoonest);
  const locked = sorted.filter(c => c.phase !== 'opened');
  return [...locked, ...sorted.filter(c => c.phase === 'opened').slice(0, RECENT_OPENED)];
}

export function heroList<T extends HomeCapsule>(list: T[], now: number): T[] {
  return trayOrder(list, now).filter(c => c.phase !== 'opened').slice(0, HERO_MAX);
}

export function sortCapsules<T extends HomeCapsule>(list: T[], mode: HomeSort): T[] {
  if (mode === 'soonest') return [...list].sort(bySoonest);
  const created = (c: HomeCapsule) => ms((c as Partial<HomeCapsuleFull>).createdAt ?? c.progressFrom) || 0;
  return [...list].sort((a, b) => (created(b) - created(a)) || a.id.localeCompare(b.id));
}

export function inviteFrom(row: HomeInviteRow & { capsules: NonNullable<HomeInviteRow['capsules']> }): HomeInvite {
  return {
    capsuleId: row.capsules.id,
    title: row.capsules.title,
    ownerName: row.capsules.owner?.display_name?.trim() || 'Someone',
  };
}
