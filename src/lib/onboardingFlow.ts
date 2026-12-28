// Pure rules for onboarding. No react-native imports (see onboardingFlow.test.ts).
import type { OccasionKey } from './awardPool';
import type { Moment } from './onboardingMoments';

/**
 * The background behind each moment. Copied from the `hero` colours in
 * homeCapsules.ts, which doesn't export them; each sits near its moment's icon.
 */
export const MOMENT_GRADIENTS: Record<OccasionKey, readonly [string, string, string]> = {
  wedding: ['#FC6A5B', '#B4377F', '#3A1E7A'],
  vacation: ['#0E7C66', '#0B4A5A', '#0B1F3F'],
  party: ['#D98A24', '#B8433A', '#4A1430'],
  milestone: ['#4C8C2F', '#146152', '#082A33'],
  baby: ['#1C8FB0', '#1F4E9E', '#121A4A'],
  general: ['#3D6BF2', '#4B2FB3', '#1B1145'],
};

/** What the capsule is called: the person's own words, else the moment's seed. */
export function displayTitle(typed: string, moment: Moment): string {
  return typed.trim() ? typed : moment.titleSeed;
}

/**
 * What Step 1 opens with. With no name from a provider, handle_new_user saves the
 * email's local part, clamped to 30; offering that back shows people their email.
 */
export function prefillName(name: string | null | undefined, email: string | null | undefined): string {
  if (!name) return '';
  const fallback = Array.from((email ?? 'user').split('@')[0]).slice(0, 30).join('');
  return name.trim() === fallback.trim() ? '' : name;
}

/** Typing your own name moves an untouched default to `general`; a tapped moment stays. */
export function momentAfterTyping(current: Moment, tapped: boolean, typed: string, general: Moment): Moment {
  return !tapped && typed.trim() ? general : current;
}

/** Whole time left, each at least two digits. */
export function countdownParts(target: Date, now: Date): { days: string; hrs: string; min: string } {
  const total = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 60000));
  const two = (n: number) => String(n).padStart(2, '0');
  return { days: two(Math.floor(total / 1440)), hrs: two(Math.floor(total / 60) % 24), min: two(total % 60) };
}

/** The date sheet's shortcuts from `today`, at the time of day of `time`. Months clamp. */
export function quickDates(today: Date, time: Date): { label: string; date: Date }[] {
  const at = (days: number, months: number) => {
    const y = today.getFullYear();
    const m = today.getMonth() + months;
    const day = Math.min(today.getDate(), new Date(y, m + 1, 0).getDate()) + days;
    return new Date(y, m, day, time.getHours(), time.getMinutes(), 0, 0);
  };
  return [
    { label: 'Tomorrow', date: at(1, 0) },
    { label: '1 week', date: at(7, 0) },
    { label: '1 month', date: at(0, 1) },
    { label: '3 months', date: at(0, 3) },
  ];
}
