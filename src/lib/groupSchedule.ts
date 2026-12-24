// Pure decisions behind the New group and Manage group forms. No react-native imports.
import { computeUpcomingOccurrences, RecurrenceAnchor, RecurrenceInterval } from './recurrence';

export interface ScheduleDraft {
  recurrence: RecurrenceInterval;
  anchor: RecurrenceAnchor;
  unlockDays: number;
  reminderLeadHours: number | null;
}

export type FormMode = 'new' | 'manage';

export const DAY_PRESETS = [7, 30, 90];
export const REMINDER_OPTIONS: (number | null)[] = [null, 24, 72, 168];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** February offers 29: the schedule falls back to the 28th in other years. */
export const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Every field is UTC, like the math that reads it (see recurrence.ts). */
export function seedAnchor(stored: Partial<RecurrenceAnchor>, now: Date): RecurrenceAnchor {
  return {
    weekday: stored.weekday ?? now.getUTCDay(),
    dayOfMonth: stored.dayOfMonth ?? now.getUTCDate(),
    month: stored.month ?? now.getUTCMonth() + 1,
    day: stored.day ?? now.getUTCDate(),
    hour: stored.hour ?? 9,
    minute: stored.minute ?? 0,
  };
}

/**
 * A day picked here is stored in UTC. At noon on this device the UTC day is the
 * same one, so "the 23rd" starts on the 23rd; in the evening it would be the 22nd.
 */
function localNoon(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
}

export function defaultAnchor(now = new Date()): RecurrenceAnchor {
  return atLocalNoon(seedAnchor({}, localNoon(now)), now);
}

export function atLocalNoon(anchor: RecurrenceAnchor, now: Date): RecurrenceAnchor {
  const noon = localNoon(now);
  return { ...anchor, hour: noon.getUTCHours(), minute: noon.getUTCMinutes() };
}

/** What was typed, held to the database's 1 to 365 days. */
export function clampDays(text: string, fallback: number): number {
  const typed = parseInt(text, 10);
  return Number.isNaN(typed) ? fallback : Math.max(1, Math.min(365, typed));
}

export function scheduleChanged(saved: ScheduleDraft, draft: ScheduleDraft): boolean {
  if (draft.recurrence !== saved.recurrence) return true;
  const a = saved.anchor;
  const b = draft.anchor;
  if (draft.recurrence === 'manual') return false;
  if (a.hour !== b.hour || a.minute !== b.minute) return true;
  // Only the fields this interval reads: a day picked for another one and then left doesn't count.
  if (draft.recurrence === 'weekly') return a.weekday !== b.weekday;
  if (draft.recurrence === 'monthly') return a.dayOfMonth !== b.dayOfMonth;
  return a.month !== b.month || a.day !== b.day;
}

export interface GroupPatch {
  name?: string;
  recurrence?: RecurrenceInterval;
  anchor?: RecurrenceAnchor;
  unlockDurationHours?: number;
  reminderLeadHours?: number | null;
}

/**
 * Only what changed, for updateGroup: sending the schedule or the reminder
 * re-arms the reminder, so a rename must carry neither.
 */
export function groupPatch(
  saved: { name: string; draft: ScheduleDraft },
  current: { name: string; draft: ScheduleDraft },
): GroupPatch {
  const patch: GroupPatch = {};
  const { draft } = current;
  const repeats = draft.recurrence !== 'manual';
  if (current.name.trim() !== saved.name.trim()) patch.name = current.name.trim();
  if (scheduleChanged(saved.draft, draft)) {
    patch.recurrence = draft.recurrence;
    if (repeats) patch.anchor = draft.anchor;
  }
  // An Off group shows no lock length, so its stored one is left alone.
  if (repeats && draft.unlockDays !== saved.draft.unlockDays) patch.unlockDurationHours = draft.unlockDays * 24;
  const lead = repeats ? draft.reminderLeadHours : null;
  if (lead !== (saved.draft.recurrence === 'manual' ? null : saved.draft.reminderLeadHours)) patch.reminderLeadHours = lead;
  return patch;
}

/** "Sun, Jan 3" in the device's time, with the year when it is more than 11 months away. */
export function dayLabel(date: Date, now: number): string {
  const far = new Date(now);
  far.setMonth(far.getMonth() + 11);
  const year = date > far ? `, ${date.getFullYear()}` : '';
  return `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}${year}`;
}

/** "1 week", "4 weeks", "1 month", "1 year", otherwise "10 days". */
export function lockLabel(days: number): string {
  const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (days % 365 === 0) return count(days / 365, 'year');
  if (days % 30 === 0) return count(days / 30, 'month');
  if (days % 7 === 0) return count(days / 7, 'week');
  return count(days, 'day');
}

export function reminderLabel(hours: number | null): string {
  return hours === null ? 'Off' : lockLabel(hours / 24);
}

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

/** The value of the Day row. */
export function dayValue({ recurrence, anchor }: ScheduleDraft): string {
  if (recurrence === 'weekly') return LONG_WEEKDAYS[anchor.weekday!];
  if (recurrence === 'yearly') return `${LONG_MONTHS[anchor.month! - 1]} ${anchor.day}`;
  return anchor.dayOfMonth === 31 ? 'Last day' : `The ${ordinal(anchor.dayOfMonth!)}`;
}

export type SentencePart = { text: string; accent?: boolean };

export function scheduleSentence(draft: ScheduleDraft): SentencePart[] {
  const { recurrence, anchor, unlockDays } = draft;
  if (recurrence === 'manual') return [{ text: 'Only when someone in the group starts one.' }];
  const [every, when] = recurrence === 'weekly' ? ['week', dayValue(draft)]
    : recurrence === 'yearly' ? ['year', dayValue(draft)]
    : ['month', anchor.dayOfMonth === 31 ? 'the last day' : `the ${ordinal(anchor.dayOfMonth!)}`];
  return [
    { text: `Every ${every} on ` },
    { text: when, accent: true },
    { text: ', locked for ' },
    { text: lockLabel(unlockDays), accent: true },
    { text: '.' },
  ];
}

/** The next starts of a repeating draft. */
function starts(draft: ScheduleDraft, now: number, count: number): Date[] {
  return computeUpcomingOccurrences(draft.recurrence, draft.anchor, new Date(now), count);
}

const opening = (start: Date, days: number) => new Date(start.getTime() + days * DAY_MS);
const PERIOD = { weekly: 'week', monthly: 'month', yearly: 'year' } as const;

export interface NextRow { when: string; title: string; sub: string; now: boolean }

export function whatHappensNext({ draft, people, now, mode }: {
  draft: ScheduleDraft;
  people: number;
  now: number;
  mode: FormMode;
}): NextRow[] {
  const everyone = people === 2 ? 'Both of you are in it' : people > 2 ? `All ${people} people are in it` : 'Just you for now';
  const opens = { title: 'It opens', sub: 'Everyone sees it at once' };
  if (draft.recurrence === 'manual') {
    const rows = [
      { when: 'Today', title: 'You make the group', sub: everyone, now: true },
      { when: 'Any time', title: 'Someone starts one', sub: 'Everyone joins, no invites', now: false },
      { when: 'Its date', ...opens, now: false },
    ];
    return mode === 'new' ? rows : rows.slice(1);
  }

  const [start, after] = starts(draft, now, 2);
  const rows: { at: Date; title: string; sub: string; now: boolean }[] = [];
  if (draft.reminderLeadHours !== null) {
    const at = new Date(start.getTime() - draft.reminderLeadHours * HOUR_MS);
    if (at.getTime() > now) rows.push({ at, title: 'Reminder', sub: 'Everyone gets a heads-up', now: false });
  }
  rows.push(
    { at: start, title: `${mode === 'new' ? 'First' : 'Next'} capsule starts`, sub: everyone, now: true },
    { at: opening(start, draft.unlockDays), ...opens, now: false },
    { at: after, title: 'The next one starts', sub: `And so on, every ${PERIOD[draft.recurrence]}`, now: false },
  );
  // A long lock can open after the next one has started.
  return rows
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map(({ at, ...row }) => ({ when: dayLabel(at, now), ...row }));
}

export function pausedNote(draft: ScheduleDraft, now: number): string {
  const [start] = starts(draft, now, 1);
  const period = PERIOD[draft.recurrence as keyof typeof PERIOD];
  return `No capsules start by themselves. Turn it back on today and the next one is ${dayLabel(start, now)}. Missed ${period}s aren’t made up.`;
}

export type Summary = { title: string; sub: string };

export function daySummary(draft: ScheduleDraft, now: number, mode: FormMode): Summary {
  const [start] = starts(draft, now, 1);
  return {
    title: `${mode === 'new' ? 'First' : 'Next'} one starts ${dayLabel(start, now)}`,
    sub: `It opens ${dayLabel(opening(start, draft.unlockDays), now)}`,
  };
}

export function lockSummary(draft: ScheduleDraft, now: number, mode: FormMode): Summary {
  const [start] = starts(draft, now, 1);
  return {
    title: `The ${mode === 'new' ? 'first' : 'next'} one opens ${dayLabel(opening(start, draft.unlockDays), now)}`,
    sub: `${lockLabel(draft.unlockDays)} after it starts`,
  };
}

export function reminderSummary(draft: ScheduleDraft, now: number): Summary {
  const lead = draft.reminderLeadHours;
  if (lead === null) return { title: 'No reminder', sub: 'Capsules start without a heads-up' };
  const [first, second] = starts(draft, now, 2).map(d => new Date(d.getTime() - lead * HOUR_MS));
  return {
    title: `Reminder goes out ${dayLabel(first.getTime() > now ? first : second, now)}`,
    sub: `${reminderLabel(lead)} before each capsule starts`,
  };
}
