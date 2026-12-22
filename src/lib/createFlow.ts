// Pure rules for the create flow: moments, suggested dates, validation and the
// lines that describe a draft. No react-native imports (see createFlow.test.ts).
import type { CreateDraft, FieldErrors } from '../components/create/types';
import type { OccasionKey } from './awardPool';
import { defaultUnlockTonight } from './calendarRange';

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
export function validateDraft(d: CreateDraft, now: Date): FieldErrors | null {
  if (!d.title.trim()) return { title: 'Give your capsule a name.' };
  if (d.title.trim().length > 100) return { title: 'Name must be 100 characters or less.' };
  if (d.note.trim().length > 500) return { note: 'Description must be 500 characters or less.' };
  if (d.unlockMode !== 'proximity') {
    if (!d.unlockAt || Number.isNaN(d.unlockAt.getTime())) return { unlockAt: 'Set a valid unlock date.' };
    if (d.unlockAt <= now) return { unlockAt: 'Unlock date must be in the future.' };
    if (d.startAt && d.startAt >= d.unlockAt) return { startAt: 'Start date must be before the unlock date.' };
    if (d.closeAt && d.closeAt >= d.unlockAt) return { closeAt: 'Uploads deadline must be before the unlock date.' };
  }
  // Independent of unlock_mode: unlock_at is just a placeholder in proximity
  // mode, but the start/deadline RLS gates apply regardless of mode, so this
  // must always run or a proximity capsule can end up with Starts after the
  // Uploads Deadline and never receive a single upload.
  if (d.startAt && d.closeAt && d.startAt >= d.closeAt) {
    return { startAt: 'Start date must be before the uploads deadline.' };
  }
  if (d.votingHours < 1 || d.votingHours > 720) {
    return { votingHours: 'Voting window must be between 1 and 720 hours.' };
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

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TOGETHER = 'When you’re together';

/** 'Dec 27 · 9:00 AM', with the year only when it isn't `now`'s. */
function dayAndTime(date: Date, now: Date): string {
  const year = date.getFullYear() === now.getFullYear() ? '' : `, ${date.getFullYear()}`;
  const h = date.getHours();
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${MONTHS[date.getMonth()]} ${date.getDate()}${year} · ${h % 12 || 12}:${min} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Whole calendar days, so times of day and DST don't count. */
function daysBetween(from: Date, to: Date): number {
  const utc = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

export function opensLine(d: CreateDraft, now: Date): { title: string; sub: string } {
  if (d.unlockMode === 'proximity') return { title: TOGETHER, sub: 'Opens once everyone is in the same place' };
  const title = `${WEEKDAYS[d.unlockAt.getDay()]}, ${dayAndTime(d.unlockAt, now)}`;
  if (d.unlockMode === 'both') return { title, sub: 'Then once everyone is in the same place' };
  const match = suggestionAt(d, allSuggestions(d.occasion, d.eventDay, now));
  if (match) return { title, sub: match.caption };
  const days = daysBetween(now, d.unlockAt);
  return { title, sub: days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days` };
}

export function shortOpens(d: CreateDraft): string {
  if (d.unlockMode === 'proximity') return TOGETHER;
  const now = new Date();
  const when = dayAndTime(d.unlockAt, now);
  // With a year there's no room for the weekday too.
  if (d.unlockAt.getFullYear() !== now.getFullYear()) return when;
  return `${WEEKDAYS[d.unlockAt.getDay()].slice(0, 3)}, ${when}`;
}

/**
 * Where a deadline starts when it's switched on: the picker's own default, or,
 * when that is past the opening, a day before it (half way there if that's sooner).
 */
export function firstDeadline(d: CreateDraft, fallback: Date, now: Date): Date {
  if (d.unlockMode === 'proximity' || fallback < d.unlockAt) return fallback;
  const left = d.unlockAt.getTime() - now.getTime();
  return new Date(d.unlockAt.getTime() - Math.min(86_400_000, left / 2));
}

export function optionsSummary(d: CreateDraft, liveSupported: boolean): string {
  return [
    d.surprise ? 'Surprise' : 'Surprise off',
    // Only mentioned when the platform can actually do it, so the summary
    // never advertises something the device won't show.
    ...(liveSupported ? [d.liveActivity ? 'Live countdown' : 'Live countdown off'] : []),
    `${d.votingHours}h voting`,
  ].join(' · ');
}

/** The owner takes one of the member spots. */
export function inviteLimit(memberCap: number): number {
  return memberCap - 1;
}
