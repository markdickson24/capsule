export type RecurrenceInterval = 'weekly' | 'monthly' | 'yearly' | 'manual';

export interface RecurrenceAnchor {
  weekday?: number;    // 0 (Sun) - 6 (Sat) — required for 'weekly'
  dayOfMonth?: number; // 1-31 — required for 'monthly'
  month?: number;      // 1-12 — required for 'yearly'
  day?: number;        // 1-31 — required for 'yearly'
  // computeNextOccurrence reads every field as UTC and uses UTC accessors only,
  // so its result is the same in any runtime timezone. nextOccurrenceInZone
  // (below) reads the same fields as wall clock in the zone it is given. Never
  // use a local Date accessor or mutator in this module.
  hour: number;        // 0-23
  minute: number;      // 0-59
}

function daysInMonth(year: number, month1to12: number): number {
  // Day 0 of the following month = the last day of the target month.
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

// Clamps `day` to the last valid day of the given month (e.g. day 31 in a
// 30-day month becomes that month's 30th) rather than overflowing into the
// next month.
function clampedDate(year: number, month1to12: number, day: number, hour: number, minute: number): Date {
  const clampedDay = Math.min(day, daysInMonth(year, month1to12));
  return new Date(Date.UTC(year, month1to12 - 1, clampedDay, hour, minute, 0, 0));
}

export function computeNextOccurrence(
  interval: RecurrenceInterval,
  anchor: RecurrenceAnchor,
  from: Date,
): Date | null {
  if (interval === 'manual') return null;

  if (interval === 'weekly') {
    if (anchor.weekday === undefined) throw new Error('weekly recurrence requires anchor.weekday');
    const diffToWeekday = (anchor.weekday - from.getUTCDay() + 7) % 7;
    const candidate = new Date(from.getTime());
    candidate.setUTCDate(from.getUTCDate() + diffToWeekday);
    candidate.setUTCHours(anchor.hour, anchor.minute, 0, 0);
    if (candidate <= from) candidate.setUTCDate(candidate.getUTCDate() + 7);
    return candidate;
  }

  if (interval === 'monthly') {
    if (anchor.dayOfMonth === undefined) throw new Error('monthly recurrence requires anchor.dayOfMonth');
    let year = from.getUTCFullYear();
    let month = from.getUTCMonth() + 1; // 1-12
    let candidate = clampedDate(year, month, anchor.dayOfMonth, anchor.hour, anchor.minute);
    if (candidate <= from) {
      month += 1;
      if (month > 12) { month = 1; year += 1; }
      candidate = clampedDate(year, month, anchor.dayOfMonth, anchor.hour, anchor.minute);
    }
    return candidate;
  }

  // yearly
  if (anchor.month === undefined || anchor.day === undefined) {
    throw new Error('yearly recurrence requires anchor.month and anchor.day');
  }
  const year = from.getUTCFullYear();
  let candidate = clampedDate(year, anchor.month, anchor.day, anchor.hour, anchor.minute);
  if (candidate <= from) {
    candidate = clampedDate(year + 1, anchor.month, anchor.day, anchor.hour, anchor.minute);
  }
  return candidate;
}

export function computeUpcomingOccurrences(
  interval: RecurrenceInterval,
  anchor: RecurrenceAnchor,
  from: Date,
  count: number,
): Date[] {
  if (interval === 'manual') return [];
  const results: Date[] = [];
  let cursor = from;
  for (let i = 0; i < count; i++) {
    const next = computeNextOccurrence(interval, anchor, cursor);
    if (!next) break;
    results.push(next);
    cursor = next;
  }
  return results;
}

// ── Wall clock in a time zone ───────────────────────────────────────────────
// What the server does for a group with a time_zone (group_next_occurrence in
// 20261224120000_groups_rework.sql). Intl only: Hermes has no other zone data.

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface ZonedParts { year: number; month: number; day: number; weekday: number; hour: number; minute: number }

const formatters = new Map<string, Intl.DateTimeFormat | null>();

/** Null for UTC, and for a zone this device doesn't know: throwing would take down a render. */
function formatter(timeZone: string): Intl.DateTimeFormat | null {
  let found = formatters.get(timeZone);
  if (found === undefined) {
    try {
      found = new Intl.DateTimeFormat('en-US', {
        timeZone, hour12: false, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
      });
    } catch {
      found = null;
    }
    formatters.set(timeZone, found);
  }
  return found;
}

/** The calendar and clock of `date` in the zone; null means UTC. */
export function zonedParts(date: Date, timeZone: string | null): ZonedParts {
  const format = timeZone ? formatter(timeZone) : null;
  if (!format) {
    return {
      year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
      weekday: date.getUTCDay(), hour: date.getUTCHours(), minute: date.getUTCMinutes(),
    };
  }
  const got: Record<string, number> = {};
  for (const part of format.formatToParts(date)) got[part.type] = Number(part.value);
  const { year, month, day, minute } = got;
  // Some engines write midnight as 24.
  return { year, month, day, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(), hour: got.hour % 24, minute };
}

/**
 * The instant a wall clock in the zone shows this. As Postgres: a time skipped by
 * a clock change takes the offset from before it, a repeated one the offset after.
 */
function zonedInstant(year: number, month: number, day: number, hour: number, minute: number, timeZone: string | null): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const offset = (at: number) => {
    const p = zonedParts(new Date(at), timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at;
  };
  const before = offset(wall - DAY_MS);
  const after = offset(wall + DAY_MS);
  return new Date(offset(wall - after) === after ? wall - after : wall - before);
}

/**
 * The first occurrence MORE THAN ONE HOUR after `from`, with the anchor read as
 * wall clock in the zone (null = UTC). Null for manual, or a missing anchor field.
 */
export function nextOccurrenceInZone(
  interval: RecurrenceInterval,
  anchor: RecurrenceAnchor,
  timeZone: string | null,
  from: Date,
): Date | null {
  const { weekday, dayOfMonth, month, day, hour, minute } = anchor;
  if (interval === 'manual'
    || (interval === 'weekly' && weekday === undefined)
    || (interval === 'monthly' && dayOfMonth === undefined)
    || (interval === 'yearly' && (month === undefined || day === undefined))) return null;

  const after = from.getTime() + HOUR_MS;
  const local = zonedParts(new Date(after), timeZone);
  for (let i = 0; i < 3; i++) {
    let date: Date;
    if (interval === 'weekly') {
      date = new Date(Date.UTC(local.year, local.month - 1, local.day + ((weekday! - local.weekday + 7) % 7) + 7 * i));
    } else {
      const year = interval === 'yearly' ? local.year + i : local.year;
      const monthNo = interval === 'yearly' ? month! : local.month + i; // may pass 12; Date.UTC carries it
      date = clampedDate(year, monthNo, interval === 'yearly' ? day! : dayOfMonth!, 0, 0);
    }
    const at = zonedInstant(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), hour, minute, timeZone);
    if (at.getTime() > after) return at;
  }
  return null;
}
