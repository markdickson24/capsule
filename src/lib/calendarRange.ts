// Pure date math for the create and date sheets.

/** Local-calendar-day number, so times of day don't affect comparisons. */
export function dayKey(d: Date): number {
  return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();
}

/**
 * Create screen's default unlock date: tonight at 11:59 PM, so the date shown
 * is today but still in the future. Within an hour of midnight it rolls to
 * tomorrow night, so the default never fails "must be in the future".
 */
export function defaultUnlockTonight(now: Date): Date {
  const d = new Date(now);
  d.setHours(23, 59, 0, 0);
  if (d.getTime() - now.getTime() < 60 * 60_000) d.setDate(d.getDate() + 1);
  return d;
}
