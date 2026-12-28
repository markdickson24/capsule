// What the join-a-group sheet says. No react-native imports.
import { dayLabel, timeLabel } from './groupSchedule';
import { zonedParts } from './recurrence';
import { LOOKUP_ERRORS } from './joinPreview';
import type { GroupPreview } from './joinGroup';

const DAY_MS = 86_400_000;
const LONG_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SPANS = { weekly: 'week', monthly: 'month', yearly: 'year' };

export function peopleLine(n: number): string {
  return n === 1 ? '1 person is in' : `${n} people are in`;
}

/** In the device's zone. A bare weekday only means something within 6 days. */
export function opensTitle(opensAt: string, now: number, timeZone: string): string {
  const date = new Date(opensAt);
  const { weekday, hour, minute } = zonedParts(date, timeZone);
  // "Sun, Jan 3" without its short weekday.
  const day = date.getTime() - now > 6 * DAY_MS ? dayLabel(date, now, timeZone).slice(3) : '';
  return `Everything opens ${LONG_WEEKDAYS[weekday]}${day} at ${timeLabel(hour, minute)}`;
}

export interface JoinRow {
  icon: 'camera' | 'lock' | 'photo';
  title: string;
  sub: string;
}

export function joinRows(
  { recurrence, opensAt, hasLast }: Pick<GroupPreview, 'recurrence' | 'opensAt' | 'hasLast'>,
  now: number, timeZone: string,
): JoinRow[] {
  const span = recurrence === 'manual' ? null : SPANS[recurrence];
  const rows: JoinRow[] = [
    { icon: 'camera', title: span ? `Add photos all ${span}` : 'Add photos together', sub: 'Anything counts.' },
  ];
  if (opensAt) rows.push({ icon: 'lock', title: opensTitle(opensAt, now, timeZone), sub: 'Until then they stay locked.' });
  if (hasLast) {
    rows.push({
      icon: 'photo',
      title: span ? `Last ${span}’s photos are yours too` : 'The last capsule is yours too',
      sub: 'So there’s something to look at right now.',
    });
  }
  return rows;
}

export const GROUP_LOOKUP_ERRORS = {
  notFound: { title: LOOKUP_ERRORS.notFound.title, sub: 'The group doesn’t exist or its code has changed.' },
  connection: LOOKUP_ERRORS.connection,
};
