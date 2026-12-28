// Pure logic for other people's profiles: the shared capsules and the invite list.
// No react-native imports: tested by publicProfile.test.ts under plain tsx.

export type CapsuleTiming = {
  id: string;
  status: string;
  unlock_at: string;
  unlock_mode: string;
  unlocked_at?: string | null;
};

import { dayText, shortDayText } from './dateText';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TOGETHER = 'Opens when you’re together';

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : NaN);

export const isSealed = (c: CapsuleTiming) => c.status !== 'unlocked';

/** A proximity unlock_at is a placeholder; a 'both' capsule past its date only waits for people. */
export function waitsForPeople(c: Pick<CapsuleTiming, 'unlock_at' | 'unlock_mode'>, now: number): boolean {
  return c.unlock_mode === 'proximity' || (c.unlock_mode === 'both' && ms(c.unlock_at) <= now);
}

/** When it opened; null when only the placeholder date of a proximity capsule is left. */
function openedAt(c: CapsuleTiming): string | null {
  return c.unlocked_at ?? (c.unlock_mode === 'proximity' ? null : c.unlock_at);
}

/** "Dec 27", with the year only when it isn't this one. */
export function dayLabel(d: Date, now: number): string {
  return shortDayText(d, now);
}

/** Under the title on a shared capsule's tile. */
export function tileSub(c: CapsuleTiming, now: number): string {
  if (!isSealed(c)) {
    const at = ms(openedAt(c));
    if (Number.isNaN(at)) return 'Opened';
    const d = new Date(at);
    return `Opened ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }
  if (waitsForPeople(c, now)) return TOGETHER;
  // Due, but the status hasn't flipped yet.
  if (ms(c.unlock_at) <= now) return 'Opening…';
  const d = new Date(c.unlock_at);
  return `Opens ${dayText(d, now)}`;
}

/** Under the title in the invite list. */
export function inviteSub(c: CapsuleTiming, now: number): string {
  if (waitsForPeople(c, now)) return TOGETHER;
  if (ms(c.unlock_at) <= now) return 'Opening…';
  const d = new Date(c.unlock_at);
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return 'Opens today';
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (d.toDateString() === tomorrow.toDateString()) return 'Opens tomorrow';
  return `Opens ${dayLabel(d, now)}`;
}

/** Sealed first by soonest opening (undated last), then opened newest first. */
export function capsuleOrder<T extends CapsuleTiming>(list: T[], now: number): T[] {
  const rank = (c: T) => (!isSealed(c) ? 2 : waitsForPeople(c, now) ? 1 : 0);
  return [...list].sort((a, b) =>
    (rank(a) - rank(b))
    || (rank(a) === 0 ? ms(a.unlock_at) - ms(b.unlock_at) : 0)
    || (rank(a) === 2 ? (ms(openedAt(b)) || 0) - (ms(openedAt(a)) || 0) : 0)
    || a.id.localeCompare(b.id));
}

export function togetherCount(n: number): string {
  return `${n} ${n === 1 ? 'capsule' : 'capsules'} together`;
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || 'They';
}
