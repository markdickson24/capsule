// Pure rules for the create flow: moments, suggested dates, validation and the
// lines that describe a draft. No react-native imports (see createFlow.test.ts).
import type { CreateDraft, FieldErrors } from '../components/create/types';
import type { OccasionKey } from './awardPool';
import { defaultUnlockTonight } from './calendarRange';
import { dayAndTimeText, durationText } from './dateText';
import { relativeDay } from './relativeDay';

export const MOMENTS: { key: OccasionKey; label: string; hint: string }[] = [
  { key: 'wedding', label: 'Wedding', hint: 'Opens next morning' },
  { key: 'vacation', label: 'Trip', hint: 'Opens back home' },
  { key: 'party', label: 'Party', hint: 'Opens tomorrow' },
  { key: 'milestone', label: 'Milestone', hint: 'Opens in a year' },
  { key: 'baby', label: 'Baby', hint: 'Opens at year one' },
  { key: 'general', label: 'Something else', hint: 'You pick the date' },
];

export type Suggestion = { id: string; label: string; date: Date; caption: string };

const QUESTIONS: Record<OccasionKey, string | null> = {
  wedding: 'When’s the wedding?',
  vacation: 'When do you get back?',
  party: 'When’s the party?',
  milestone: 'When’s the big day?',
  baby: 'When’s the birthday?',
  general: null,
};

export function eventQuestion(o: OccasionKey): string | null {
  return QUESTIONS[o];
}

type Step = { days?: number; months?: number };
// id, label, step from the event day, hour, caption
type Rule = [string, string, Step, number, string];

const RULES: Record<Exclude<OccasionKey, 'general'>, Rule[]> = {
  wedding: [
    ['next-morning', 'Next morning', { days: 1 }, 9, 'The morning after the wedding'],
    ['week', 'A week after', { days: 7 }, 19, 'A week after the wedding'],
    ['month', 'A month after', { months: 1 }, 19, 'A month after the wedding'],
    ['year', 'First anniversary', { months: 12 }, 19, 'On your first anniversary'],
  ],
  vacation: [
    ['back-home', 'Back home', { days: 1 }, 19, 'The evening after you get back'],
    ['week', 'A week after', { days: 7 }, 19, 'A week after you get back'],
    ['month', 'A month after', { months: 1 }, 19, 'A month after you get back'],
    ['year', 'A year on', { months: 12 }, 19, 'A year after the trip'],
  ],
  party: [
    ['next-morning', 'Next morning', { days: 1 }, 10, 'The morning after the party'],
    ['week', 'A week after', { days: 7 }, 19, 'A week after the party'],
    ['month', 'A month after', { months: 1 }, 19, 'A month after the party'],
    ['year', 'A year on', { months: 12 }, 19, 'A year after the party'],
  ],
  milestone: [
    ['year', 'In a year', { months: 12 }, 19, 'A year after the big day'],
    ['month', 'A month after', { months: 1 }, 19, 'A month after the big day'],
    ['six-months', 'Six months after', { months: 6 }, 19, 'Six months after the big day'],
    ['five-years', 'Five years on', { months: 60 }, 19, 'Five years after the big day'],
  ],
  baby: [
    ['year', 'First birthday', { months: 12 }, 9, 'On the first birthday'],
    ['month', 'A month after', { months: 1 }, 19, 'A month after the birthday'],
    ['six-months', 'Six months after', { months: 6 }, 19, 'Six months after the birthday'],
    ['five-years', 'Fifth birthday', { months: 60 }, 9, 'On the fifth birthday'],
  ],
};

/** `from` moved by whole days or months, at `hour`. Months clamp to the last day. */
function stepped(from: Date, { days = 0, months = 0 }: Step, hour: number): Date {
  const y = from.getFullYear();
  const m = from.getMonth() + months;
  const lastDay = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(from.getDate(), lastDay) + days, hour, 0, 0, 0);
}

/** Every suggestion, past ones included. */
function allSuggestions(o: OccasionKey, eventDay: Date, now: Date): Suggestion[] {
  if (o === 'general') {
    const tonight = defaultUnlockTonight(now);
    return [
      {
        id: 'tonight', label: 'Tonight', date: tonight,
        caption: tonight.getDate() === now.getDate() ? 'Tonight before midnight' : 'Tomorrow before midnight',
      },
      { id: 'tomorrow', label: 'Tomorrow', date: stepped(now, { days: 1 }, 19), caption: 'Tomorrow evening' },
      { id: 'week', label: 'In a week', date: stepped(now, { days: 7 }, 19), caption: 'A week from today' },
      { id: 'month', label: 'In a month', date: stepped(now, { months: 1 }, 19), caption: 'A month from today' },
    ];
  }
  return RULES[o].map(([id, label, step, hour, caption]) => ({
    id, label, caption, date: stepped(eventDay, step, hour),
  }));
}

export function suggestDates(o: OccasionKey, eventDay: Date, now: Date): Suggestion[] {
  return allSuggestions(o, eventDay, now).filter(s => s.date > now);
}

// An event day far enough back leaves no suggestion; tonight is the fallback.
function defaultDate(o: OccasionKey, eventDay: Date, now: Date): Date {
  return suggestDates(o, eventDay, now)[0]?.date ?? defaultUnlockTonight(now);
}

export function initialDraft(
  p: { title?: string; note?: string; group?: CreateDraft['group']; groupUnlockHours?: number | null },
  now: Date,
): CreateDraft {
  return {
    occasion: 'wedding',
    title: p.title ?? '',
    note: p.note ?? '',
    coverUri: null,
    unlockMode: 'time',
    unlockAt: p.groupUnlockHours
      ? new Date(now.getTime() + p.groupUnlockHours * 3_600_000)
      : defaultDate('wedding', now, now),
    unlockPicked: !!p.groupUnlockHours,
    eventDay: new Date(now),
    startAt: null,
    closeAt: null,
    votingHours: 48,
    surprise: true,
    liveActivity: true,
    invitees: [],
    group: p.group ?? null,
  };
}

export function withMoment(d: CreateDraft, o: OccasionKey, now: Date): CreateDraft {
  return { ...d, occasion: o, unlockAt: d.unlockPicked ? d.unlockAt : defaultDate(o, d.eventDay, now) };
}

const suggestionAt = (d: CreateDraft, list: Suggestion[]) =>
  list.find(s => s.date.getTime() === d.unlockAt.getTime());

export function withEventDay(d: CreateDraft, day: Date, now: Date): CreateDraft {
  const selected = suggestionAt(d, allSuggestions(d.occasion, d.eventDay, now));
  const moved = selected && suggestDates(d.occasion, day, now).find(s => s.id === selected.id);
  // A date nobody chose follows the event day even when its suggestion has gone.
  const rest = d.unlockPicked ? d.unlockAt : defaultDate(d.occasion, day, now);
  return { ...d, eventDay: day, unlockAt: moved ? moved.date : rest };
}

/** First failure only, in the order the old create screen checked them. */
export function validateDraft(
  d: CreateDraft,
  now: Date,
  /** Set for a saved capsule being changed; left out by Create. */
  editing?: { unlockChanged: boolean },
): FieldErrors | null {
  if (!d.title.trim()) return { title: 'Give your capsule a name.' };
  if (d.title.trim().length > 100) return { title: 'Name must be 100 characters or less.' };
  if (d.note.trim().length > 500) return { note: 'Description must be 500 characters or less.' };
  if (d.unlockMode !== 'proximity') {
    if (!d.unlockAt || Number.isNaN(d.unlockAt.getTime())) return { unlockAt: 'Set a valid opening date.' };
    // An old capsule's passed date is only refused once it's being changed.
    if (d.unlockAt <= now && (!editing || editing.unlockChanged)) return { unlockAt: 'Opening date must be in the future.' };
    if (d.startAt && d.startAt >= d.unlockAt) return { startAt: 'Start date must be before the opening date.' };
    if (d.closeAt && d.closeAt >= d.unlockAt) return { closeAt: 'Uploads deadline must be before the opening date.' };
  }
  if (!editing && d.closeAt && d.closeAt <= now) return { closeAt: 'Uploads deadline must be in the future.' };
  // Independent of unlock_mode: unlock_at is just a placeholder in proximity
  // mode, but the start/deadline RLS gates apply regardless of mode, so this
  // must always run or a proximity capsule can end up with Starts after the
  // Uploads Deadline and never receive a single upload.
  if (d.startAt && d.closeAt && d.startAt >= d.closeAt) {
    return { startAt: 'Start date must be before the uploads deadline.' };
  }
  if (d.votingHours < 1 || d.votingHours > 720) {
    return { votingHours: 'Voting must stay open for 1 hour to 30 days.' };
  }
  return null;
}

// Dates compare by time, invitees by id; everything else is JSON-safe.
const snapshot = (d: CreateDraft) =>
  JSON.stringify({ ...d, invitees: d.invitees.map(i => i.id).sort(), group: d.group?.id ?? null },
    Object.keys(d).sort());

export function isDirty(d: CreateDraft, initial: CreateDraft): boolean {
  return snapshot(d) !== snapshot(initial);
}

const TOGETHER = 'When you’re together';

export function opensLine(d: CreateDraft, now: Date): { title: string; sub: string } {
  if (d.unlockMode === 'proximity') return { title: TOGETHER, sub: 'Opens once everyone is in the same place' };
  const title = dayAndTimeText(d.unlockAt, now);
  if (d.unlockMode === 'both') return { title, sub: 'Then once you’re all together' };
  const match = suggestionAt(d, allSuggestions(d.occasion, d.eventDay, now));
  if (match) return { title, sub: match.caption };
  return { title, sub: relativeDay(d.unlockAt, now) ?? 'That time has passed' };
}

export function shortOpens(d: CreateDraft): string {
  if (d.unlockMode === 'proximity') return TOGETHER;
  return dayAndTimeText(d.unlockAt, new Date());
}

/** The custom voting field takes whole days. Over 30 saves 30, not the digits typed on the way. */
export function votingHoursFromDays(text: string): number | null {
  const days = /^\d+$/.test(text.trim()) ? Number(text) : 0;
  return days >= 1 ? Math.min(days, 30) * 24 : null;
}

/** 'start' is when uploads open, 'close' when they stop. */
export type UploadDate = 'start' | 'close';

const minuteOf = (d: Date) => Math.floor(d.getTime() / 60_000);

/** Why this upload date can't be used. Null (no date) is always fine. */
export function uploadDateProblem(kind: UploadDate, value: Date | null, d: CreateDraft, now: Date): string | null {
  if (!value) return null;
  const at = minuteOf(value);
  if (d.unlockMode !== 'proximity' && at >= minuteOf(d.unlockAt)) return 'Pick a time before it opens.';
  if (kind === 'start') {
    return d.closeAt && at >= minuteOf(d.closeAt) ? 'Pick a time before uploads close.' : null;
  }
  if (d.startAt && at <= minuteOf(d.startAt)) return 'Pick a time after uploads open.';
  // A deadline already saved may have passed; only a new one has to be ahead.
  if (at <= minuteOf(now) && !(d.closeAt && at === minuteOf(d.closeAt))) return 'That time has already passed.';
  return null;
}

/** Noon dates on offer for an upload date, only the ones that would be accepted. */
export function uploadSuggestions(kind: UploadDate, d: CreateDraft, now: Date): { label: string; date: Date }[] {
  const at = (label: string, step: Step) => ({ label, date: stepped(now, step, 12) });
  const all = kind === 'start'
    ? [
      at('Tomorrow', { days: 1 }),
      at('This weekend', { days: (6 - now.getDay() + 7) % 7 }),
      at('In 3 days', { days: 3 }),
      at('In a week', { days: 7 }),
    ]
    : [
      at('Tomorrow', { days: 1 }),
      at('In 3 days', { days: 3 }),
      at('In a week', { days: 7 }),
      at('In a month', { months: 1 }),
    ];
  // On a Saturday afternoon "This weekend" at noon is already gone.
  return all.filter(s => s.date > now && !uploadDateProblem(kind, s.date, d, now));
}

export function optionsSummary(d: CreateDraft, liveSupported: boolean): string {
  return [
    d.surprise ? 'Surprise' : 'Surprise off',
    // Only mentioned when the platform can actually do it, so the summary
    // never advertises something the device won't show.
    ...(liveSupported ? [d.liveActivity ? 'Live countdown' : 'Live countdown off'] : []),
    `${durationText(d.votingHours)} voting`,
  ].join(' · ');
}

/** The owner takes one of the member spots. */
export function inviteLimit(memberCap: number): number {
  return memberCap - 1;
}
