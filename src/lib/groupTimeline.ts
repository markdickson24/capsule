// Pure decisions behind the group page. No react-native imports.
import { nextOccurrenceInZone, zonedParts, RecurrenceAnchor, RecurrenceInterval } from './recurrence';
import { dayLabel, deviceTimeZone, MONTHS } from './groupSchedule';
import type { GroupRow } from './groups';

export interface TimelineCapsule {
  id: string;
  title: string;
  status: string;
  unlock_at: string;
  unlock_mode: string;
  unlocked_at: string | null;
  contribution_start_at: string | null;
  /** Started by the group's schedule. */
  from_schedule: boolean;
  created_at: string;
}

export type CapsulePhase = 'opened' | 'notStarted' | 'together' | 'locked';

export type TimelineItem<C extends TimelineCapsule = TimelineCapsule> = { key: string } & (
  /** A null date is a paused schedule. */
  | { kind: 'next'; label: string; date: Date | null }
  | { kind: 'nudge'; label: string }
  /** `collecting` is the scheduled capsule taking photos now; there is at most one, first. */
  | { kind: 'capsule'; label: string; capsule: C; phase: CapsulePhase; collecting: boolean }
  /** Owner only: Pro has lapsed, so nothing new starts. */
  | { kind: 'lapsed'; label: string }
  /** The capsules aren't known: still loading, or the load failed. */
  | { kind: 'pending' }
  | { kind: 'empty' }
  | { kind: 'made'; label: string }
  /** Stands in for 'made' when older capsules exist that the viewer can't see. */
  | { kind: 'joinedLater'; label: string }
);

const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

type Schedule = Pick<GroupRow,
  'recurrence_interval' | 'recurrence_paused_at' | 'next_capsule_at' | 'time_zone' | 'anchor_weekday' |
  'anchor_day_of_month' | 'anchor_month' | 'anchor_day' | 'anchor_hour' | 'anchor_minute'>;

// A row without the field its interval needs gives no occurrence, as on the server.
const storedAnchor = (group: Schedule): RecurrenceAnchor => ({
  weekday: group.anchor_weekday ?? undefined,
  dayOfMonth: group.anchor_day_of_month ?? undefined,
  month: group.anchor_month ?? undefined,
  day: group.anchor_day ?? undefined,
  hour: group.anchor_hour ?? 9,
  minute: group.anchor_minute ?? 0,
});

/** When the schedule fires next: the server's own date while it is ahead, else worked out. */
export function nextOccurrence(group: Schedule, now: number): Date | null {
  if (group.recurrence_paused_at !== null || group.recurrence_interval === 'manual') return null;
  if (group.next_capsule_at && new Date(group.next_capsule_at).getTime() > now) return new Date(group.next_capsule_at);
  return nextOccurrenceInZone(group.recurrence_interval, storedAnchor(group), group.time_zone, new Date(now));
}

/**
 * Scheduled capsules are named "<group> — Jan 11 – 17"; the group part is noise
 * here, whatever the group has been renamed to since.
 */
export function capsuleName(title: string, groupName: string, fromSchedule = false): string {
  const prefix = `${groupName} — `;
  const dash = title.indexOf(' — ');
  const rest = title.startsWith(prefix) ? title.slice(prefix.length)
    : fromSchedule && dash >= 0 ? title.slice(dash + 3)
    : '';
  return rest.trim() || title || groupName;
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

// As the server picks it (_group_collecting_capsule): a proximity date is a placeholder.
const isCollecting = (c: TimelineCapsule, now: number) =>
  c.from_schedule && c.status !== 'unlocked' && c.unlock_mode === 'time' && new Date(c.unlock_at).getTime() > now;

const DAY_MS = 86_400_000;

/** "You joined the week of Feb 8", or null when there is nothing older to explain. */
function joinedLaterLabel(
  group: Schedule & Pick<GroupRow, 'created_at'>,
  capsules: TimelineCapsule[],
  viewerJoinedAt: string,
  deviceZone: string,
): string | null {
  const made = new Date(group.created_at).getTime();
  const joined = new Date(viewerJoinedAt).getTime();
  const scheduled = capsules.filter(c => c.from_schedule).map(c => new Date(c.created_at).getTime());
  // RLS hides older capsules, so a late oldest one is the sign that they exist.
  if (joined - made <= DAY_MS || scheduled.length === 0 || Math.min(...scheduled) - made <= DAY_MS) return null;

  const zone = group.time_zone ?? deviceZone;
  if (group.recurrence_interval === 'weekly') {
    // An hour back undoes the margin: any opening after they joined counts.
    const opening = nextOccurrenceInZone('weekly', storedAnchor(group), group.time_zone, new Date(joined - 3_600_000));
    if (opening) {
      const at = zonedParts(opening, zone);
      const week = new Date(Date.UTC(at.year, at.month - 1, at.day - 6));
      return `You joined the week of ${MONTHS[week.getUTCMonth()]} ${week.getUTCDate()}`;
    }
  }
  const at = zonedParts(new Date(joined), zone);
  return `You joined in ${group.recurrence_interval === 'yearly' ? at.year : LONG_MONTHS[at.month - 1]}`;
}

export function timelineItems<C extends TimelineCapsule>({
  capsules, group, now, showNudge, viewerJoinedAt, isOwner, ownerLapsed, deviceZone = deviceTimeZone(),
}: {
  /** Null while unknown. */
  capsules: C[] | null;
  group: Schedule & Pick<GroupRow, 'created_at'>;
  now: number;
  showNudge: boolean;
  /** The viewer's group_members.joined_at; null while unknown. */
  viewerJoinedAt: string | null;
  isOwner: boolean;
  /** The owner no longer has Pro. Never true while entitlements are loading. */
  ownerLapsed: boolean;
  deviceZone?: string;
}): TimelineItem<C>[] {
  const items: TimelineItem<C>[] = [];
  const repeats = group.recurrence_interval !== 'manual';
  const paused = group.recurrence_paused_at !== null;
  const collecting = capsules?.filter(c => isCollecting(c, now))
    .sort((a, b) => opensAt(a) - opensAt(b))[0];

  const push = (capsule: C) => {
    const phase = capsulePhase(capsule, now);
    const at = openedAt(capsule);
    const label = phase === 'notStarted' ? 'Not started yet'
      : phase !== 'opened' ? 'Now · locked'
      : at === null ? 'Opened' : `Opened ${shortDate(new Date(at), now)}`;
    items.push({ key: capsule.id, kind: 'capsule', capsule, phase, label, collecting: capsule === collecting });
  };

  if (collecting) push(collecting);
  // Unknown capsules may include a collecting one, so nothing is promised yet.
  const idle = !!capsules && !collecting;
  const lapsed = repeats && idle && isOwner && ownerLapsed;
  if (repeats && paused) {
    items.push({ key: 'next', kind: 'next', date: null, label: 'Next · paused' });
  } else if (repeats && idle && !lapsed) {
    const date = nextOccurrence(group, now);
    if (date) items.push({ key: 'next', kind: 'next', date, label: `Next · ${dayLabel(date, now)}` });
  }
  if (lapsed) items.push({ key: 'lapsed', kind: 'lapsed', label: 'Today' });
  if (showNudge) items.push({ key: 'nudge', kind: 'nudge', label: 'Today' });

  if (!capsules) {
    items.push({ key: 'pending', kind: 'pending' });
  } else if (capsules.length === 0) {
    if (items.length === 0) items.push({ key: 'empty', kind: 'empty' });
  } else {
    capsules.filter(c => c !== collecting && c.status !== 'unlocked')
      .sort((a, b) => (opensAt(a) === opensAt(b) ? 0 : opensAt(a) < opensAt(b) ? -1 : 1))
      .forEach(push);
    capsules.filter(c => c.status === 'unlocked')
      .sort((a, b) => (openedAt(b) ?? 0) - (openedAt(a) ?? 0))
      .forEach(push);
  }

  const later = capsules && viewerJoinedAt ? joinedLaterLabel(group, capsules, viewerJoinedAt, deviceZone) : null;
  if (later) {
    items.push({ key: 'joinedLater', kind: 'joinedLater', label: later });
  } else {
    const made = new Date(group.created_at);
    const today = made.toDateString() === new Date(now).toDateString();
    items.push({ key: 'made', kind: 'made', label: `Group made ${today ? 'today' : shortDate(made, now)}` });
  }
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
