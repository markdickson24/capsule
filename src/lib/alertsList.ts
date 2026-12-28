// Pure layout and copy rules for the Alerts tab. No react-native import —
// asserted under Tier 0 in alertsList.test.ts.

import { dayText, timeText } from './dateText';

export type NotificationRow = {
  id: string;
  capsule_id: string | null;
  group_id: string | null;
  actor_id: string | null;
  type:
    | 'invite'
    | 'unlock'
    | 'unlock_reminder'
    | 'reaction'
    | 'superlative_suggested'
    | 'superlative_closing_soon'
    | 'superlative_won'
    | 'friend_request'
    | 'friend_accept'
    | 'group_capsule'
    | 'group_capsule_upcoming'
    | 'contribution_activity'
    | 'contribution_nudge'
    | 'capsule_started';
  sent_at: string;
  read_at: string | null;
  count: number | null;
  capsules: {
    id: string;
    owner_id: string;
    title: string;
    unlock_at: string | null;
    status: string;
    cover_key: string | null;
    superlative_voting_closes_at?: string | null;
    owner?: { display_name: string | null } | null;
  } | null;
  groups: { name: string } | null;
  actor: { id: string; display_name: string; avatar_url: string | null } | null;
};

export type DisplayNotification = NotificationRow & { reactionCount?: number; groupCount?: number };

export type AlertSection<T> = { title: string; items: T[] };

type Day = 'today' | 'yesterday' | 'earlier';

/** Calendar days in the phone's time zone, not 24-hour windows. */
export function dayOf(iso: string, nowMs: number): Day {
  const now = new Date(nowMs);
  const sent = new Date(iso).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  // Built from the date parts so a 23 or 25 hour day can't shift the line.
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  if (sent >= today) return 'today';
  return sent >= yesterday ? 'yesterday' : 'earlier';
}

/** Non-empty sections in screen order, newest first inside each. */
export function alertSections<T extends { sent_at: string }>(
  items: T[],
  needsAnswer: (item: T) => boolean,
  nowMs: number,
): AlertSection<T>[] {
  const newest = [...items].sort((a, b) => (a.sent_at < b.sent_at ? 1 : -1));
  const rest = newest.filter(n => !needsAnswer(n));
  return [
    { title: 'Needs your answer', items: newest.filter(needsAnswer) },
    { title: 'Today', items: rest.filter(n => dayOf(n.sent_at, nowMs) === 'today') },
    { title: 'Yesterday', items: rest.filter(n => dayOf(n.sent_at, nowMs) === 'yesterday') },
    { title: 'Earlier', items: rest.filter(n => dayOf(n.sent_at, nowMs) === 'earlier') },
  ].filter(s => s.items.length > 0);
}

/** The grey line under a row: a time for recent days, a date before that. */
export function subLine(type: string, sentAt: string, nowMs: number): string {
  const when = dayOf(sentAt, nowMs) !== 'earlier' ? timeText(sentAt) : dayText(sentAt, nowMs);
  return type === 'unlock' ? `See what’s inside · ${when}` : when;
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** What comes before the capsule name on a closing-soon row, true when read. */
export function votingClosingText(closesAt: string | null | undefined, nowMs: number): string {
  const closes = closesAt ? new Date(closesAt).getTime() : NaN;
  if (Number.isNaN(closes)) return 'Voting closes in 2 hours in ';
  if (closes <= nowMs) return 'Voting has closed in ';
  const min = Math.ceil((closes - nowMs) / 60_000);
  const left = min < 60 ? plural(min, 'minute')
    : min < 48 * 60 ? plural(Math.round(min / 60), 'hour')
    : plural(Math.round(min / (24 * 60)), 'day');
  return `Voting closes in ${left} in `;
}

export function inviteSubtitle(ownerName: string | null | undefined): string {
  const first = ownerName?.trim().split(/\s+/)[0];
  return first ? `${first} invited you` : 'You were invited';
}

/** Invite rows have no actor: the capsule's owner sent them. */
export function isFromBlocked(
  row: { type: string; actor_id: string | null; capsules: { owner_id: string } | null },
  blocked: ReadonlySet<string>,
): boolean {
  if (row.actor_id && blocked.has(row.actor_id)) return true;
  return row.type === 'invite' && !!row.capsules && blocked.has(row.capsules.owner_id);
}

/** Each capsule once, for the cover lookup. */
export function coverRows(items: NotificationRow[]): NonNullable<NotificationRow['capsules']>[] {
  return [...new Map(items.flatMap(n => (n.capsules ? [[n.capsules.id, n.capsules] as const] : []))).values()];
}
