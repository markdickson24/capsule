// Pure rules for Edit capsule. The form reuses Create's rules and wording
// through toDraft. No react-native imports (see editCapsule.test.ts).
import type { CreateDraft } from '../components/create/types';
import type { UnlockMode } from '../types/database';
import { opensLine } from './createFlow';
import { durationText } from './dateText';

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
  return { title: line.title, sub: f.unlockMode === 'time' && f.unlockAt <= now ? 'That time has passed' : line.sub };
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

/** Whether the opening was touched; a mode switch counts, the date may be stale. */
export function unlockChanged(form: EditForm, loaded: EditForm): boolean {
  return form.unlockMode !== loaded.unlockMode || minute(form.unlockAt) !== minute(loaded.unlockAt);
}

export function editOptionsSummary(f: EditForm, liveSupported: boolean): string {
  return [
    'Uploads',
    ...(liveSupported ? [f.liveActivity ? 'Live countdown' : 'Live countdown off'] : []),
    `${durationText(f.votingHours)} voting`,
  ].join(' · ');
}

/** Who a new date affects: the owner knows, so nothing when they're alone. */
export function movesFor(people: number): string | null {
  if (people < 2) return null;
  return `This moves the countdown for ${people === 2 ? 'both of you' : `all ${people} people`}.`;
}
