// Pure words and picks for the group page's big card and week rows. No react-native imports.
import { MONTHS, timeLabel } from './groupSchedule';
import type { RecurrenceInterval } from './recurrence';

const LONG_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const STRIP_SIZE = 4;

export const collectingTitle = (interval: Exclude<RecurrenceInterval, 'manual'>) =>
  ({ weekly: 'This week', monthly: 'This month', yearly: 'This year' })[interval];

/** "Opens Sunday at 8 PM", in the device's time. A weekday only names the coming week. */
export function opensLine(unlockAt: string, now: number): string {
  const at = new Date(unlockAt);
  const today = new Date(now);
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  const year = at.getFullYear() === today.getFullYear() ? '' : `, ${at.getFullYear()}`;
  const day = days <= 0 ? 'today' : days < 7 ? LONG_WEEKDAYS[at.getDay()] : `${MONTHS[at.getMonth()]} ${at.getDate()}${year}`;
  return `Opens ${day} at ${timeLabel(at.getHours(), at.getMinutes())}`;
}

const photos = (n: number) => `${n} photo${n === 1 ? '' : 's'}`;
export const photoCount = (n: number) => (n === 0 ? 'No photos' : photos(n));
export const waitingLabel = (n: number) => (n === 0 ? 'No photos yet' : `${photos(n)} waiting`);

export interface StripItem {
  id: string;
  uploader_id: string;
  media_type: string;
  storage_key: string;
  thumbnail_key: string | null;
}

/** The pictures a row shows. A video without a thumbnail has none. */
export function stripKeys(items: StripItem[], blocked: ReadonlySet<string>): string[] {
  return items
    .flatMap(m => (blocked.has(m.uploader_id) ? []
      : m.thumbnail_key ?? (m.media_type === 'photo' ? m.storage_key : [])))
    .slice(0, STRIP_SIZE);
}
