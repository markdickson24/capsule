// Pure decisions behind the group page. No react-native imports.
import { computeUpcomingOccurrences, RecurrenceInterval } from './recurrence';
import type { GroupRow } from './groups';

export interface TimelineCapsule {
  id: string;
  title: string;
  status: string;
  unlock_at: string;
  unlock_mode: string;
  unlocked_at: string | null;
  contribution_start_at: string | null;
}

export type CapsulePhase = 'opened' | 'notStarted' | 'together' | 'locked';

export type TimelineItem<C extends TimelineCapsule = TimelineCapsule> = { key: string } & (
  /** A null date is a paused schedule. */
  | { kind: 'next'; label: string; date: Date | null }
  | { kind: 'nudge'; label: string }
  | { kind: 'capsule'; label: string; capsule: C; phase: CapsulePhase }
  /** The capsules aren't known: still loading, or the load failed. */
  | { kind: 'pending' }
  | { kind: 'empty' }
  | { kind: 'made'; label: string }
);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function nextOccurrence(group: GroupRow, now: number): Date | null {
  if (group.recurrence_paused_at !== null || group.recurrence_interval === 'manual') return null;
  const from = new Date(now);
  // Old or hand-edited rows can lack the field this interval needs, which makes
  // the call throw, on the render path with no error boundary above it.
  const anchor = {
    weekday: group.anchor_weekday ?? from.getUTCDay(),
    dayOfMonth: group.anchor_day_of_month ?? from.getUTCDate(),
    month: group.anchor_month ?? from.getUTCMonth() + 1,
    day: group.anchor_day ?? from.getUTCDate(),
    hour: group.anchor_hour ?? 9,
    minute: group.anchor_minute ?? 0,
  };
  try {
    return computeUpcomingOccurrences(group.recurrence_interval, anchor, from, 1)[0] ?? null;
  } catch {
    return null;
  }
}

/** The cron names capsules "<group> — December 2026"; the group part is noise here. */
export function capsuleName(title: string, groupName: string): string {
  const prefix = `${groupName} — `;
  const rest = title.startsWith(prefix) ? title.slice(prefix.length).trim() : '';
  return rest || title || groupName;
}

/** Matches capsuleTitleDate in the create-group-capsules function, which runs in UTC. */
export function nextCapsuleName(date: Date, interval: RecurrenceInterval): string {
  const day = interval === 'weekly' ? ` ${date.getUTCDate()},` : '';
  return `${LONG_MONTHS[date.getUTCMonth()]}${day} ${date.getUTCFullYear()}`;
}

/** "Dec 1", with the year when it isn't this year. */
function shortDate(date: Date, now: number): string {
  const year = date.getFullYear() === new Date(now).getFullYear() ? '' : `, ${date.getFullYear()}`;
  return `${MONTHS[date.getMonth()]} ${date.getDate()}${year}`;
}

function nextLabel(date: Date, now: number): string {
  const far = new Date(now);
  far.setMonth(far.getMonth() + 11);
  const year = date > far ? `, ${date.getFullYear()}` : '';
  return `Next · ${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}${year}`;
}

export function capsulePhase(c: TimelineCapsule, now: number): CapsulePhase {
  if (c.status === 'unlocked') return 'opened';
  if (c.contribution_start_at && new Date(c.contribution_start_at).getTime() > now) return 'notStarted';
  // A proximity unlock_at is a placeholder: it must never be shown or counted to.
  return c.unlock_mode === 'proximity' ? 'together' : 'locked';
}

const opensAt = (c: TimelineCapsule) => (c.unlock_mode === 'proximity' ? Infinity : new Date(c.unlock_at).getTime());

function openedAt(c: TimelineCapsule): number | null {
  const iso = c.unlocked_at ?? (c.unlock_mode === 'proximity' ? null : c.unlock_at);
  return iso ? new Date(iso).getTime() : null;
}

export function timelineItems<C extends TimelineCapsule>({ capsules, group, nextDate, now, showNudge }: {
  /** Null while unknown. */
  capsules: C[] | null;
  group: Pick<GroupRow, 'recurrence_interval' | 'recurrence_paused_at' | 'created_at'>;
  nextDate: Date | null;
  now: number;
  showNudge: boolean;
}): TimelineItem<C>[] {
  const items: TimelineItem<C>[] = [];
  const paused = group.recurrence_paused_at !== null;
  if (group.recurrence_interval !== 'manual' && (paused || nextDate)) {
    const date = paused ? null : nextDate;
    items.push({ key: 'next', kind: 'next', date, label: date ? nextLabel(date, now) : 'Next · paused' });
  }
  if (showNudge) items.push({ key: 'nudge', kind: 'nudge', label: 'Today' });

  if (!capsules) {
    items.push({ key: 'pending', kind: 'pending' });
  } else if (capsules.length === 0) {
    if (items.length === 0) items.push({ key: 'empty', kind: 'empty' });
  } else {
    const waiting = capsules.filter(c => c.status !== 'unlocked')
      .sort((a, b) => (opensAt(a) === opensAt(b) ? 0 : opensAt(a) < opensAt(b) ? -1 : 1));
    for (const capsule of waiting) {
      const phase = capsulePhase(capsule, now);
      const label = phase === 'notStarted' ? 'Not started yet' : 'Now · locked';
      items.push({ key: capsule.id, kind: 'capsule', capsule, phase, label });
    }
    const opened = capsules.filter(c => c.status === 'unlocked')
      .sort((a, b) => (openedAt(b) ?? 0) - (openedAt(a) ?? 0));
    for (const capsule of opened) {
      const at = openedAt(capsule);
      const label = at === null ? 'Opened' : `Opened ${shortDate(new Date(at), now)}`;
      items.push({ key: capsule.id, kind: 'capsule', capsule, phase: 'opened', label });
    }
  }

  const made = new Date(group.created_at);
  const today = made.toDateString() === new Date(now).toDateString();
  items.push({ key: 'made', kind: 'made', label: `Group made ${today ? 'today' : shortDate(made, now)}` });
  return items;
}

export function metaLine(
  people: number,
  group: Pick<GroupRow, 'recurrence_interval' | 'recurrence_paused_at'>,
): { people: string; schedule: string | null } {
  const { recurrence_interval: interval, recurrence_paused_at: pausedAt } = group;
  return {
    people: people > 1 ? `${people} people` : 'Just you',
    schedule: interval === 'manual' ? null : pausedAt !== null ? 'Paused' : `Repeats ${interval}`,
  };
}

export function ownerFirst<M extends { user_id: string; joined_at: string }>(members: M[], ownerId: string): M[] {
  return [...members].sort((a, b) =>
    Number(b.user_id === ownerId) - Number(a.user_id === ownerId) || a.joined_at.localeCompare(b.joined_at));
}
