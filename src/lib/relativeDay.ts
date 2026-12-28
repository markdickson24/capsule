// "Tomorrow", "In 3 days": how far off a picked date is, counted in calendar
// days so tomorrow noon doesn't read "Today" at 3 PM. Null once it has passed.

/** Whole calendar days, so times of day and DST don't count. */
function daysBetween(from: Date, to: Date): number {
  const utc = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

export function relativeDay(date: Date, now: Date): string | null {
  if (date < now) return null;
  const days = daysBetween(now, date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 7) return `In ${days} days`;
  const weeks = Math.floor(days / 7);
  if (weeks === 1) return 'In 1 week';
  if (days < 30) return `In ${weeks} weeks`;
  const months = Math.floor(days / 30);
  if (months === 1) return 'In 1 month';
  if (months < 12) return `In ${months} months`;
  return `In ${Math.floor(months / 12)} year${Math.floor(months / 12) > 1 ? 's' : ''}`;
}
