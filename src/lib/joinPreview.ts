// The join card's data and wording: one shape for the capsule_join_preview row.
// No react-native imports: tested by joinPreview.test.ts under plain tsx.
import { dayLabel, waitsForPeople } from './publicProfile';

export type JoinPreview = {
  id: string;
  title: string;
  ownerName: string;
  ownerAvatar: string | null;
  memberCount: number;
  alreadyMember: boolean;
  /** Invited but never accepted. Accepting is an UPDATE, not an INSERT. */
  isPending: boolean;
  // Optional: the server only sends these once the preview migration is applied.
  opensAt?: string;
  together?: boolean;
  opened?: boolean;
  hasCover?: boolean;
};

export function parseJoinPreview(row: any, now = Date.now()): JoinPreview {
  return {
    id: row.id,
    title: row.title,
    ownerName: row.owner_name ?? 'Unknown',
    ownerAvatar: row.owner_avatar ?? null,
    memberCount: Number(row.member_count) || 0,
    alreadyMember: !!row.already_member,
    isPending: !!row.is_pending,
    opensAt: row.unlock_at ?? undefined,
    together: row.unlock_mode
      ? waitsForPeople({ unlock_at: row.unlock_at ?? '', unlock_mode: row.unlock_mode }, now)
      : undefined,
    opened: row.is_open ?? undefined,
    hasCover: row.has_cover ?? undefined,
  };
}

/** When it opens; null when the server didn't say, so the line is left out. */
export function openingLine(p: Pick<JoinPreview, 'opensAt' | 'together' | 'opened'>, now: number): string | null {
  if (p.opened) return 'Already open';
  if (p.together) return 'Opens when you’re together';
  if (!p.opensAt) return null;
  const d = new Date(p.opensAt);
  if (Number.isNaN(d.getTime())) return null;
  // Due, but the status hasn't flipped yet.
  if (d.getTime() <= now) return 'Unlocking…';
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : `, ${d.getFullYear()}`;
  const time = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
  // dayLabel against itself: "Dec 27", leaving the year to the rule above.
  return `Opens ${weekday}, ${dayLabel(d, d.getTime())}${year} · ${time}`;
}

export function memberLine(n: number): string {
  return `${n} ${n === 1 ? 'member' : 'members'}`;
}

export const LOOKUP_ERRORS = {
  badCode: { title: 'Not a valid Capsule invite', sub: 'Try again.' },
  notFound: { title: 'This invite doesn’t work', sub: 'The capsule doesn’t exist or the invite has expired.' },
  signedOut: { title: 'You’re not signed in', sub: 'Sign in to join a capsule.' },
  other: { title: 'Something went wrong', sub: 'Please try again.' },
};
export type LookupError = { title: string; sub: string };

// JoinCard's measurements, here so the contrast test uses the real ones.
export const CARD = {
  minHeight: 190,
  padTop: 20,
  padBottom: 18,
  eyebrowLine: 18,
  titleGap: 4,
  titleLine: 31,
  openingGap: 5,
  openingLine: 20,
  ownerGap: 16,
  avatar: 32,
  maxFontScale: 1.3,
  eyebrowAlpha: 0.9,
};
/**
 * Black over a cover photo, top to bottom. Darker at the top than Figma: the
 * first line must stay readable over a white photo, wherever the card puts it.
 */
export const PHOTO_FADE = {
  alphas: [0.45, 0.6, 0.72, 0.88],
  locations: [0, 0.1, 0.42, 1],
} as const;
/** Flat black over the gradient, for white text on the lightest palette. */
export const GRADIENT_SHADE = 0.3;
