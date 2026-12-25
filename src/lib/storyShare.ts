// Pure wait length, wording, details, photo choice, reminder and award for
// share-to-story. No react-native import: Tier 0 tested in storyShare.test.ts.

export type StoryStyle = 'full' | 'print';
export type StoryFormat = 'one' | 'several' | 'sticker';
export type Wait = { kind: 'days'; days: number } | { kind: 'overnight' } | { kind: 'short' };

type CapsuleDates = {
  created_at?: string | null;
  contribution_start_at?: string | null;
  unlocked_at?: string | null;
  unlock_at?: string | null;
  unlock_mode?: string | null;
};

const HOUR = 3_600_000;

const time = (s: string | null | undefined): number | null => {
  const t = s ? Date.parse(s) : NaN;
  return Number.isNaN(t) ? null : t;
};

/** In proximity mode `unlock_at` is a placeholder, never a real opening. */
const openedTime = (c: CapsuleDates) =>
  time(c.unlocked_at) ?? (c.unlock_mode === 'proximity' ? null : time(c.unlock_at));

/** True when the span takes in all of 1am to 5am, local time, on some day. */
function ranOvernight(start: number, end: number): boolean {
  const d = new Date(start);
  return [0, 1].some(add => {
    const [y, m, day] = [d.getFullYear(), d.getMonth(), d.getDate() + add];
    return start <= new Date(y, m, day, 1).getTime() && end >= new Date(y, m, day, 5).getTime();
  });
}

// Date.UTC of the local date, so a 23 or 25 hour day still counts as one.
const dayNumber = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / (24 * HOUR);
};

export function waitFor(c: CapsuleDates): Wait {
  const starts = [time(c.created_at), time(c.contribution_start_at)].filter((t): t is number => t !== null);
  const end = openedTime(c);
  if (starts.length === 0 || end === null) return { kind: 'short' };
  const start = Math.max(...starts);
  if (end <= start) return { kind: 'short' };
  if (end - start < 24 * HOUR) return { kind: ranOvernight(start, end) ? 'overnight' : 'short' };
  return { kind: 'days', days: Math.max(1, dayNumber(end) - dayNumber(start)) };
}

export type WaitWords = { lead: string | null; big: string; tail: string; line1: string; line2: string; sticker: string };

const num = (n: number) => n.toLocaleString('en-US');
const count = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

export function waitWords(w: Wait): WaitWords {
  if (w.kind === 'short') {
    return {
      lead: null, big: 'Fresh out', tail: 'of the capsule',
      line1: 'Fresh out', line2: 'of the capsule.', sticker: 'Fresh out of the capsule',
    };
  }
  const big = w.kind === 'days' ? count(w.days, 'day', 'days') : 'all night';
  const span = w.kind === 'days' ? `${num(w.days)}-day` : 'all-night';
  return {
    lead: 'We waited', big, tail: 'to see these',
    line1: `We waited ${big}`, line2: 'to see these.', sticker: `Worth the ${span} wait`,
  };
}

export type StoryDetails = { title: string; photos: number; people: number; opened: string | null };

export function openedLabel(c: CapsuleDates, now: number): string | null {
  const t = openedTime(c);
  if (t === null) return null;
  const d = new Date(t);
  const year = d.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year });
}

export function detailColumns(d: StoryDetails): { value: string; label: string }[] {
  const columns = [
    { value: num(d.photos), label: d.photos === 1 ? 'photo' : 'photos' },
    { value: num(d.people), label: d.people === 1 ? 'person' : 'people' },
  ];
  if (d.opened) columns.push({ value: d.opened, label: 'opened' });
  return columns;
}

export function printLine(d: StoryDetails): string {
  return `${count(d.photos, 'photo', 'photos')}, ${count(d.people, 'person', 'people')}`;
}

export type StoryPhoto = { id: string; uploaderId: string; url: string; cacheKey: string; thumbUrl: string; thumbCacheKey: string };

/** `photos` arrive newest first: mine, then everyone else's, up to four. */
export function defaultPicks(photos: StoryPhoto[], myId: string): string[] {
  const mine = photos.filter(p => p.uploaderId === myId);
  const theirs = photos.filter(p => p.uploaderId !== myId);
  return [...mine, ...theirs].slice(0, 4).map(p => p.id);
}

export function formatsFor(photoCount: number): StoryFormat[] {
  if (photoCount <= 0) return [];
  return photoCount === 1 ? ['one', 'sticker'] : ['one', 'several', 'sticker'];
}

/** A nudge, in the app only, when a shown photo is someone else's. */
export function reminderFor(shown: StoryPhoto[], myId: string, nameOf: (id: string) => string | null): string | null {
  const others = shown.filter(p => p.uploaderId !== myId);
  if (others.length === 0) return null;
  const ids = [...new Set(others.map(p => p.uploaderId))];
  const [a, b] = ids.map(id => nameOf(id)?.trim().split(/\s+/)[0] || null);

  let who = 'Someone else';
  if (ids.length === 1) who = a ?? who;
  else if (a && b) who = ids.length === 2 ? `${a} and ${b}` : `${a}, ${b} and others`;

  const one = others.length === 1;
  const what = shown.length === 1 ? 'this one' : one ? 'one of these' : 'some of these';
  return `${who} took ${what}. Make sure they're cool with you sharing ${one ? 'it' : 'them'}.`;
}

export type StoryAward = { label: string; lead: string; photoId: string | null };

/** The card for an award I won, ties included. A winning video is not offered. */
export function myAward(
  category: { label: string; target_type: 'person' | 'media' },
  winners: { target_user_id: string | null; target_media_id: string | null }[],
  photos: { id: string; uploaderId: string; isVideo: boolean }[],
  myId: string | undefined,
): StoryAward | null {
  if (!myId) return null;
  const { label } = category;
  if (category.target_type === 'person') {
    return winners.some(w => w.target_user_id === myId)
      ? { label, lead: 'My friends voted me', photoId: null }
      : null;
  }
  const photo = photos.find(p =>
    p.uploaderId === myId && !p.isVideo && winners.some(w => w.target_media_id === p.id));
  return photo ? { label, lead: 'My friends voted my photo', photoId: photo.id } : null;
}

/** Estimated width in ems of one character in heavy San Francisco. */
function glyphEm(ch: string): number {
  const code = ch.codePointAt(0)!;
  // Joiners, variation selectors and combining accents add no width.
  if (code === 0x200d || code === 0xfe0f || (code >= 0x300 && code <= 0x36f)) return 0;
  if (code >= 0x2600) return 1; // CJK and emoji
  if (/[mwMW]/.test(ch)) return 0.88;
  if (/[0-9]/.test(ch)) return 0.62;
  if (/[ijltI\s.,:;!|'’"()\-]/.test(ch)) return 0.3;
  if (ch !== ch.toLowerCase()) return 0.68;
  return 0.56;
}

/** One-line font size that fits `width`, from estimated glyph widths. */
export function fitSize(text: string, base: number, width: number, min: number): number {
  const chars = Array.from(text);
  // -3% letter spacing takes 0.03em off every character.
  const ems = chars.reduce((sum, ch) => sum + glyphEm(ch), 0) - 0.03 * chars.length;
  if (ems * base <= width) return base;
  return Math.max(min, Math.floor((width / ems) * 2) / 2);
}
