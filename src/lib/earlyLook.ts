// Who may look into a group's week before it opens, and the words for it. The
// server enforces the same rule (is_early_look_owner); this only decides what
// to draw. No react-native imports: tested by earlyLook.test.ts under plain tsx.

type Capsule = {
  from_schedule?: boolean;
  status: string;
  owner_id: string;
  group?: { created_by: string; owner_early_look: boolean } | null;
};

/** A scheduled capsule of my own early look group: its photos are mine to take down. */
export function canModerate(c: Capsule | null | undefined, userId: string): boolean {
  return !!userId && !!c?.from_schedule && c.owner_id === userId
    && c.group?.created_by === userId && c.group.owner_early_look;
}

/** The same, before it opens: only I can see inside. */
export function isEarlyLook(c: Capsule | null | undefined, userId: string): boolean {
  return canModerate(c, userId) && c!.status !== 'unlocked';
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = 24 * 60 * 60 * 1000;

export function earlyLookBanner(unlockAt: string, now: number): string {
  const wait = Date.parse(unlockAt) - now;
  const day = wait > 0 && wait <= 6 * DAY ? ` before ${WEEKDAYS[new Date(unlockAt).getDay()]}` : '';
  return `Only you can see these${day}`;
}

/** "Added Tuesday at 11:42 PM"; the date once the weekday alone could mislead. */
export function addedLine(uploadedAt: string, now: number): string {
  const d = new Date(uploadedAt);
  const day = now - d.getTime() < 6 * DAY ? WEEKDAYS[d.getDay()] : `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  const h = d.getHours();
  return `Added ${day} at ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
