// The one way dates read: "Sun, Dec 27 at 9:00 AM", in device-local time.
// Formatted by hand: Intl puts narrow spaces in. No react-native imports.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Dec 27", with the year only when it differs from now's. */
export function shortDayText(date: Date | string, now: number | Date): string {
  const d = new Date(date);
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : `, ${d.getFullYear()}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${year}`;
}

/** "Sun, Dec 27" */
export function dayText(date: Date | string, now: number | Date): string {
  return `${WEEKDAYS[new Date(date).getDay()]}, ${shortDayText(date, now)}`;
}

/** "9:00 AM" */
export function timeText(date: Date | string): string {
  const d = new Date(date);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "Sun, Dec 27 at 9:00 AM" */
export function dayAndTimeText(date: Date | string, now: number | Date): string {
  return `${dayText(date, now)} at ${timeText(date)}`;
}

/** Whole days as days, anything else as hours: "1 hour", "2 days", "36 hours". */
export function durationText(hours: number): string {
  const [n, unit] = hours % 24 === 0 ? [hours / 24, 'day'] : [hours, 'hour'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}
