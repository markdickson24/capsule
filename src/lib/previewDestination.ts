// Pure wording and ordering for the Preview screen's destination: the pill, the
// main button and the picker rows.
// No react-native imports: tested by previewDestination.test.ts under plain tsx.

import { dayLabel, waitsForPeople } from './publicProfile';

export type Destination = {
  id: string;
  title: string;
  status: string;
  owner_id: string;
  cover_key: string | null;
  unlock_at: string;
  unlock_mode: string;
  /** Photo and video caps key off the owner's tier. */
  owner: { subscription_tier: string } | null;
  from_schedule?: boolean;
  group?: { member_limit: number | null; photo_limit: number | null } | null;
  contribution_start_at?: string | null;
  contribution_lock_at?: string | null;
  /** Why it takes no uploads, as of the load; see refusalLabel. */
  refusal?: string | null;
};

export type LoadState = 'loading' | 'ready' | 'error';
export type MediaKind = 'photo' | 'video';

/** Why the server would refuse this user's upload, or null. */
export function refusalLabel(c: Destination, userId: string | undefined, now: number): string | null {
  const start = c.contribution_start_at ? Date.parse(c.contribution_start_at) : NaN;
  if (start > now) return `Photos from ${dayLabel(new Date(start), now)}`;
  // The owner may still add after the lock date: documented intent, which the server policy follows.
  if (c.contribution_lock_at && Date.parse(c.contribution_lock_at) <= now && c.owner_id !== userId) {
    return 'Closed to new photos';
  }
  return null;
}

export function opensLabel(c: Destination, now: number): string {
  if (c.status === 'unlocked') return 'Already open';
  if (waitsForPeople(c, now)) return 'Opens when you’re together';
  const d = new Date(c.unlock_at);
  // Due, but the status hasn't flipped yet.
  if (d.getTime() <= now) return 'Opening…';
  return `Opens ${dayLabel(d, now)}`;
}

/** `count` is left out while unknown, and at zero. */
export function capsuleSub(c: Destination, count: number | undefined, now: number): string {
  return count ? `${opensLabel(c, now)} · ${count} inside` : opensLabel(c, now);
}

/** Preselected first, then soonest opening; no date after those, refusing ones last. */
export function pickerOrder(list: Destination[], preselected: ReadonlySet<string>, now: number): Destination[] {
  const first = (c: Destination) => (preselected.has(c.id) ? 0 : 1);
  const undated = (c: Destination) => (waitsForPeople(c, now) ? 1 : 0);
  const refused = (c: Destination) => (c.refusal ? 1 : 0);
  return [...list].sort((a, b) =>
    (refused(a) - refused(b))
    || (first(a) - first(b))
    || (undated(a) - undated(b))
    || (undated(a) ? 0 : Date.parse(a.unlock_at) - Date.parse(b.unlock_at))
    || a.id.localeCompare(b.id));
}

/** "photo", "video" or "4 memories". */
export function mediaNoun(itemCount: number, kind: MediaKind | undefined): string {
  if (itemCount > 1) return `${itemCount} memories`;
  return kind === 'video' ? 'video' : 'photo';
}

export type DestinationState = {
  load: LoadState;
  /** In picker order. */
  capsules: Destination[];
  /** May hold a target capsule that isn't in the list. */
  selected: ReadonlySet<string>;
  itemCount: number;
  kind: MediaKind | undefined;
};

export const noCapsuleExists = (s: DestinationState) =>
  s.load === 'ready' && s.capsules.length === 0 && s.selected.size === 0;

export function pillLines(s: DestinationState, counts: Record<string, number>, now: number): { title: string; sub: string } {
  if (s.load === 'error') return { title: 'Couldn’t load capsules', sub: 'Tap to try again' };
  const several = s.itemCount > 1;
  if (noCapsuleExists(s)) {
    const what = several ? `these ${s.itemCount} memories` : `this ${mediaNoun(1, s.kind)}`;
    return { title: 'No capsule yet', sub: `Make one for ${what}` };
  }
  if (s.selected.size === 0) {
    return { title: 'Choose a capsule', sub: `Where should ${several ? 'these' : 'this'} go?` };
  }
  const chosen = s.capsules.filter(c => s.selected.has(c.id));
  if (s.selected.size === 1) {
    const c = chosen[0];
    return c ? { title: c.title, sub: capsuleSub(c, counts[c.id], now) } : { title: '1 capsule', sub: '' };
  }
  return {
    title: `${s.selected.size} capsules`,
    sub: chosen[0] ? `${chosen[0].title} + ${s.selected.size - 1} more` : '',
  };
}

export function buttonLabel(s: DestinationState): string {
  // With a capsule in hand, no signal still lets the shot be queued.
  if (s.load === 'error' && s.selected.size === 0) return 'Try again';
  if (noCapsuleExists(s)) return 'Create a capsule';
  if (s.selected.size === 0) return 'Choose a capsule';
  if (s.selected.size > 1) return `Add to ${s.selected.size} capsules`;
  const only = s.capsules.find(c => s.selected.has(c.id));
  return only ? `Add to ${only.title}` : 'Add to 1 capsule';
}

export function newCapsuleSub(itemCount: number, kind: MediaKind | undefined): string {
  return itemCount > 1
    ? 'Your memories go in once it’s made'
    : `Your ${mediaNoun(1, kind)} goes in once it’s made`;
}

export function discardSubtitle(itemCount: number, kind: MediaKind | undefined): string {
  const what = itemCount > 1 ? `These ${itemCount} memories` : `This ${mediaNoun(1, kind)}`;
  return `${what} won’t be saved to any capsule.`;
}

export function skipLabel(overCap: number): string {
  return overCap === 1 ? 'Skip this clip' : `Skip these ${overCap} clips`;
}
