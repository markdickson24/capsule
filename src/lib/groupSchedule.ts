// Pure decisions behind the New group and Manage group forms. No react-native imports.
import {
  computeNextOccurrence, nextOccurrenceInZone, zonedParts, RecurrenceAnchor, RecurrenceInterval,
} from './recurrence';
import type { GroupRow } from './groups';

export interface ScheduleDraft {
  recurrence: RecurrenceInterval;
  anchor: RecurrenceAnchor;
  /** The zone the anchor's wall clock is read in. */
  timeZone: string;
  reminderLeadHours: number | null;
  /** An older group's saved schedule: `stored` is in UTC, `shown` is it in `timeZone`. */
  legacy?: { recurrence: RecurrenceInterval; stored: RecurrenceAnchor; shown: RecurrenceAnchor };
}

export type FormMode = 'new' | 'manage';

export const REMINDER_OPTIONS: (number | null)[] = [null, 24, 72, 168];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** February offers 29: the schedule falls back to the 28th in other years. */
export const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

const DEFAULT_HOUR = 20;

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** Sunday 8 PM, or today's date at 8 PM, on the calendar of the zone. */
export function defaultAnchor(now = new Date(), timeZone = deviceTimeZone()): RecurrenceAnchor {
  const today = zonedParts(now, timeZone);
  return { weekday: 0, dayOfMonth: today.day, month: today.month, day: today.day, hour: DEFAULT_HOUR, minute: 0 };
}

export type StoredSchedule = Pick<GroupRow,
  'recurrence_interval' | 'time_zone' | 'anchor_weekday' | 'anchor_day_of_month' | 'anchor_month' | 'anchor_day' |
  'anchor_hour' | 'anchor_minute'>;

/**
 * A stored schedule as the forms show and save it. A group with a zone keeps it.
 * An older one has UTC anchors, which are converted to the device's zone here;
 * saving a schedule change then writes both.
 */
export function editableSchedule(
  group: StoredSchedule, deviceZone: string, now: Date,
): Pick<ScheduleDraft, 'anchor' | 'timeZone' | 'legacy'> {
  const timeZone = group.time_zone ?? deviceZone;
  const fresh = defaultAnchor(now, timeZone);
  const interval = group.recurrence_interval;
  if (interval === 'manual') return { anchor: fresh, timeZone };
  const stored: RecurrenceAnchor = {
    weekday: group.anchor_weekday ?? fresh.weekday,
    dayOfMonth: group.anchor_day_of_month ?? fresh.dayOfMonth,
    month: group.anchor_month ?? fresh.month,
    day: group.anchor_day ?? fresh.day,
    // The server's own fallback for a missing time.
    hour: group.anchor_hour ?? 9,
    minute: group.anchor_minute ?? 0,
  };
  if (group.time_zone) return { anchor: stored, timeZone };

  // The stored fields move by as many days as the next occurrence does between UTC and here.
  const next = computeNextOccurrence(interval, stored, now)!;
  const there = zonedParts(next, timeZone);
  const days = Math.round((Date.UTC(there.year, there.month - 1, there.day)
    - Date.UTC(next.getUTCFullYear(), next.getUTCMonth(), next.getUTCDate())) / DAY_MS);
  // In a leap year, so February 29 survives the trip.
  const date = new Date(Date.UTC(2028, stored.month! - 1, stored.day! + days));
  const anchor: RecurrenceAnchor = {
    weekday: (stored.weekday! + days + 7) % 7,
    // 31 means the last day, so it wraps both ways.
    dayOfMonth: ((stored.dayOfMonth! - 1 + days + 31) % 31) + 1,
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: there.hour,
    minute: there.minute,
  };
  return { timeZone, anchor, legacy: { recurrence: interval, stored, shown: anchor } };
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
  timeZone?: string;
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
    if (repeats) {
      patch.anchor = draft.anchor;
      patch.timeZone = draft.timeZone;
    }
  }
  const lead = repeats ? draft.reminderLeadHours : null;
  if (lead !== (saved.draft.recurrence === 'manual' ? null : saved.draft.reminderLeadHours)) patch.reminderLeadHours = lead;
  return patch;
}

/** "Sun, Jan 3" in the device's time or the zone's, with the year when it is more than 11 months away. */
export function dayLabel(date: Date, now: number, timeZone?: string): string {
  const far = new Date(now);
  far.setMonth(far.getMonth() + 11);
  const at = timeZone ? zonedParts(date, timeZone)
    : { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), weekday: date.getDay() };
  const year = date > far ? `, ${at.year}` : '';
  return `${WEEKDAYS[at.weekday]}, ${MONTHS[at.month - 1]} ${at.day}${year}`;
}

/** "8 PM", "8:30 PM". */
export function timeLabel(hour: number, minute: number): string {
  const minutes = minute ? `:${String(minute).padStart(2, '0')}` : '';
  return `${hour % 12 || 12}${minutes} ${hour < 12 ? 'AM' : 'PM'}`;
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
  const { recurrence, anchor } = draft;
  if (recurrence === 'manual') return [{ text: 'Only when someone in the group starts one.' }];
  const [every, when] = recurrence === 'weekly' ? ['week', dayValue(draft)]
    : recurrence === 'yearly' ? ['year', dayValue(draft)]
    : ['month', anchor.dayOfMonth === 31 ? 'the last day' : `the ${ordinal(anchor.dayOfMonth!)}`];
  return [{ text: `Every ${every} on ` }, { text: when, accent: true }, { text: '.' }];
}

/** The group page's "Opens Sundays at 8 PM". Empty when nothing opens by itself. */
export function scheduleLine(
  group: StoredSchedule & Pick<GroupRow, 'recurrence_paused_at'>,
  deviceZone = deviceTimeZone(),
  now = new Date(),
): string {
  const interval = group.recurrence_interval;
  if (interval === 'manual') return '';
  if (group.recurrence_paused_at !== null) return 'Paused';
  // Without the day its interval needs, the server never fires it.
  if ((interval === 'weekly' && group.anchor_weekday === null)
    || (interval === 'monthly' && group.anchor_day_of_month === null)
    || (interval === 'yearly' && (group.anchor_month === null || group.anchor_day === null))) return '';
  const { anchor } = editableSchedule(group, deviceZone, now);
  const when = interval === 'weekly' ? `${LONG_WEEKDAYS[anchor.weekday!]}s`
    : interval === 'yearly' ? `${LONG_MONTHS[anchor.month! - 1]} ${anchor.day}`
    : anchor.dayOfMonth === 31 ? 'on the last day' : `on the ${ordinal(anchor.dayOfMonth!)}`;
  return `Opens ${when} at ${timeLabel(anchor.hour, anchor.minute)}`;
}

/** The next openings of a repeating draft, as the server will pick them. */
function openings(draft: ScheduleDraft, now: number, count: number): Date[] {
  const found: Date[] = [];
  let from = new Date(now);
  // Until it is changed, the server still reads an older group's schedule in UTC.
  const old = draft.legacy;
  const inUtc = old && !scheduleChanged({ ...draft, recurrence: old.recurrence, anchor: old.shown }, draft);
  for (let i = 0; i < count; i++) {
    from = nextOccurrenceInZone(draft.recurrence, inUtc ? old.stored : draft.anchor, inUtc ? null : draft.timeZone, from)!;
    found.push(from);
  }
  return found;
}

/** "Sun, Feb 21 at 8 PM", in the schedule's own zone. */
function momentLabel(date: Date, draft: ScheduleDraft, now: number): string {
  const { hour, minute } = zonedParts(date, draft.timeZone);
  return `${dayLabel(date, now, draft.timeZone)} at ${timeLabel(hour, minute)}`;
}

const PERIOD = { weekly: 'week', monthly: 'month', yearly: 'year' } as const;

/** Only the Off rows have a date column. */
export interface NextRow { when?: string; title: string; sub: string; now: boolean }

/**
 * `collecting` is when the capsule taking photos now opens: a schedule change
 * leaves it that date. `changed` is an unsaved schedule change, which with
 * nothing collecting makes the server start a capsule at once.
 */
export function whatHappensNext({ draft, people, now, mode, collecting = null, changed = false }: {
  draft: ScheduleDraft;
  people: number;
  now: number;
  mode: FormMode;
  collecting?: number | null;
  changed?: boolean;
}): NextRow[] {
  if (draft.recurrence === 'manual') {
    const everyone = people === 2 ? 'Both of you are in it' : people > 2 ? `All ${people} people are in it` : 'Just you for now';
    const rows = [
      { when: 'Today', title: 'You make the group', sub: everyone, now: true },
      { when: 'Any time', title: 'Someone starts one', sub: 'Everyone joins, no invites', now: false },
      { when: 'Its date', title: 'It opens', sub: 'Everyone sees it at once', now: false },
    ];
    return mode === 'new' ? rows : rows.slice(1);
  }

  const current = mode === 'manage' ? collecting : null;
  const upcoming = openings(draft, current ?? now, 2).map(at => momentLabel(at, draft, now));
  const another = 'That one opens and another starts';
  const opensAndStarts = 'It opens and the next one starts';
  let rows: { title: string; sub: string }[];
  if (mode === 'new') {
    // A new group's first capsule starts as it is made.
    rows = [
      { title: 'Today', sub: 'The first capsule starts right away' },
      { title: upcoming[0], sub: opensAndStarts },
      { title: upcoming[1], sub: another },
    ];
  } else if (current !== null) {
    rows = [
      { title: momentLabel(new Date(current), draft, now), sub: `This ${PERIOD[draft.recurrence]} opens and the next one starts` },
      { title: upcoming[0], sub: another },
    ];
  } else if (changed) {
    rows = [
      { title: 'Within a minute of saving', sub: 'A capsule starts' },
      { title: upcoming[0], sub: opensAndStarts },
      { title: upcoming[1], sub: another },
    ];
  } else {
    rows = [{ title: upcoming[0], sub: 'The next capsule starts' }, { title: upcoming[1], sub: another }];
  }
  return [...rows, { title: 'And so on', sub: '' }].map((row, i) => ({ ...row, now: i === 0 }));
}

export function pausedNote(draft: ScheduleDraft, now: number, collecting: number | null = null): string {
  if (collecting !== null) {
    return `No new capsules start. The one collecting now still opens ${dayLabel(new Date(collecting), now, draft.timeZone)}.`;
  }
  const [next] = openings(draft, now, 1);
  const period = PERIOD[draft.recurrence as keyof typeof PERIOD];
  return `No capsules start by themselves. Turn it back on today and one starts right away, opening ${dayLabel(next, now, draft.timeZone)}. Missed ${period}s aren’t made up.`;
}

export type Summary = { title: string; sub: string };

export function daySummary(
  draft: ScheduleDraft, now: number, mode: FormMode, collecting: number | null = null, changed = false,
): Summary {
  const current = mode === 'manage' ? collecting : null;
  const when = momentLabel(openings(draft, current ?? now, 1)[0], draft, now);
  if (mode === 'new') return { title: 'First one starts right away', sub: `It opens ${when}` };
  if (current !== null) return { title: `After this one, opens ${when}`, sub: 'Changes start with the next capsule' };
  if (changed) return { title: 'A capsule starts within a minute of saving', sub: `It opens ${when}` };
  return { title: `Next one opens ${when}`, sub: 'Changes start with the next capsule' };
}

export function reminderSummary(draft: ScheduleDraft, now: number, collecting: number | null = null): Summary {
  const lead = draft.reminderLeadHours;
  if (lead === null) return { title: 'No reminder', sub: 'Capsules open without a heads-up' };
  const dates = collecting === null ? openings(draft, now, 2)
    : [new Date(collecting), ...openings(draft, collecting, 1)];
  const [first, second] = dates.map(d => new Date(d.getTime() - lead * HOUR_MS));
  return {
    title: `Reminder goes out ${dayLabel(first.getTime() > now ? first : second, now, draft.timeZone)}`,
    sub: `${reminderLabel(lead)} before it opens`,
  };
}
