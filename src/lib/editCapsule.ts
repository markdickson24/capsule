// Pure rules for Edit capsule. The form reuses Create's rules and wording
// through toDraft. No react-native imports (see editCapsule.test.ts).
import type { CreateDraft } from '../components/create/types';
import type { UnlockMode } from '../types/database';
import { opensLine } from './createFlow';

export type EditForm = {
  title: string;
  note: string;
  unlockMode: UnlockMode;
  /** Kept in 'proximity' mode too: unlock_at can't be null. */
  unlockAt: Date;
  startAt: Date | null;
  closeAt: Date | null;
  votingHours: number;
  liveActivity: boolean;
};

export type EditRow = {
  title: string;
  description: string | null;
  unlock_mode: UnlockMode | null;
  unlock_at: string;
  contribution_start_at: string | null;
  contribution_lock_at: string | null;
  superlative_voting_hours: number | null;
  live_activity_enabled: boolean | null;
};

const date = (iso: string | null) => (iso ? new Date(iso) : null);

export function toForm(row: EditRow): EditForm {
  return {
    title: row.title,
    note: row.description ?? '',
    unlockMode: row.unlock_mode ?? 'time',
    unlockAt: new Date(row.unlock_at),
    startAt: date(row.contribution_start_at),
    closeAt: date(row.contribution_lock_at),
    votingHours: row.superlative_voting_hours ?? 48,
    liveActivity: row.live_activity_enabled ?? true,
  };
}

/** The columns a save writes. Surprise mode is deliberately not one of them. */
export function toUpdate(f: EditForm) {
  return {
    title: f.title.trim(),
    description: f.note.trim() || null,
    unlock_at: f.unlockAt.toISOString(),
    contribution_lock_at: f.closeAt?.toISOString() ?? null,
    contribution_start_at: f.startAt?.toISOString() ?? null,
    unlock_mode: f.unlockMode,
    superlative_voting_hours: f.votingHours,
    live_activity_enabled: f.liveActivity,
  };
}

/** The form as a create draft. 'general' has no event day, so only the date counts. */
export function toDraft(f: EditForm, now: Date, surprise = true): CreateDraft {
  return {
    ...f,
    surprise,
    occasion: 'general',
    unlockPicked: true,
    eventDay: now,
    coverUri: null,
    invitees: [],
    group: null,
  };
}

/** Create's date row wording, without the captions of its suggested dates. */
export function editOpensLine(f: EditForm, now: Date) {
  // 1 ms past the saved time can't equal a suggestion, so the line says "In 5 days".
  const line = opensLine(toDraft({ ...f, unlockAt: new Date(f.unlockAt.getTime() + 1) }, now), now);
  // "Thu, Jan 21, 2027 · 7:54 PM": with a year the full weekday doesn't fit on one line.
  const title = f.unlockMode !== 'proximity' && f.unlockAt.getFullYear() !== now.getFullYear()
    ? line.title.replace(/^(\w{3})\w*,/, '$1,') : line.title;
  return { title, sub: f.unlockMode === 'time' && f.unlockAt <= now ? 'That time has passed' : line.sub };
}

const minute = (d: Date | null) => (d ? Math.floor(d.getTime() / 60_000) : null);
const comparable = (f: EditForm) => JSON.stringify([
  f.title.trim(), f.note.trim(), f.unlockMode,
  minute(f.unlockAt), minute(f.startAt), minute(f.closeAt),
  f.votingHours, f.liveActivity,
]);

export function isEdited(form: EditForm, loaded: EditForm): boolean {
  return comparable(form) !== comparable(loaded);
}

export function votingLabel(hours: number): string {
  const [n, unit] = hours % 24 === 0 ? [hours / 24, 'day'] : [hours, 'hour'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

export function editOptionsSummary(f: EditForm, liveSupported: boolean): string {
  return [
    'Uploads',
    ...(liveSupported ? [f.liveActivity ? 'Countdown' : 'Countdown off'] : []),
    `${votingLabel(f.votingHours)} voting`,
  ].join(' · ');
}

/** Who a new date affects: the owner knows, so nothing when they're alone. */
export function movesFor(people: number): string | null {
  if (people < 2) return null;
  return `This moves the countdown for ${people === 2 ? 'both of you' : `all ${people} people`}.`;
}

/** Counted from today on the calendar, so the wall-clock time survives DST. */
export function quickDates(now: Date, time: Date): { label: string; date: Date }[] {
  const at = (months: number, days: number) => {
    const y = now.getFullYear();
    const m = now.getMonth() + months;
    // Jan 31 + 1 month is the end of February, not early March.
    const day = Math.min(now.getDate(), new Date(y, m + 1, 0).getDate());
    return new Date(y, m, day + days, time.getHours(), time.getMinutes());
  };
  return [
    { label: 'Tomorrow', date: at(0, 1) },
    { label: '1 week', date: at(0, 7) },
    { label: '1 month', date: at(1, 0) },
    { label: '3 months', date: at(3, 0) },
  ];
}

/** 'Sat, Jan 2'; the year only for dates most of a year away or more. */
export function dayLabel(d: Date, now: Date): string {
  const far = Math.abs(d.getTime() - now.getTime()) > 330 * 86_400_000;
  return d.toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', ...(far ? { year: 'numeric' } : null),
  });
}

/** 'Sat, Jan 2 · 9:00 AM' */
export function whenLabel(d: Date, now: Date): string {
  return `${dayLabel(d, now)} · ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}
