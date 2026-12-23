// The made-up capsule on the sign-in screens. Its date is worked out from today
// so the countdown is always a few days out. English is spelled out by hand:
// Intl differs on Hermes.

export const SAMPLE_TITLE = 'Sam & Jo’s Wedding';
const SAMPLE_PEOPLE = 7;

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The first 9:00 AM local strictly more than four days after `now`. */
export function sampleOpensAt(now: Date): Date {
  const earliest = new Date(now);
  earliest.setDate(earliest.getDate() + 4);
  const opens = new Date(earliest);
  opens.setHours(9, 0, 0, 0);
  if (opens <= earliest) opens.setDate(opens.getDate() + 1);
  return opens;
}

export function sampleCountdown(now: Date): { days: string; hrs: string; min: string } {
  const total = Math.floor((sampleOpensAt(now).getTime() - now.getTime()) / 60000);
  const two = (n: number) => String(n).padStart(2, '0');
  return { days: two(Math.floor(total / 1440)), hrs: two(Math.floor(total / 60) % 24), min: two(total % 60) };
}

export function sampleOpensDay(now: Date): string {
  return DAYS[sampleOpensAt(now).getDay()];
}

export function sampleOpensLine(now: Date): string {
  const d = sampleOpensAt(now);
  return `Opens ${DAYS[d.getDay()].slice(0, 3)}, ${MONTHS[d.getMonth()]} ${d.getDate()} at 9:00 AM for all ${SAMPLE_PEOPLE} people`;
}
