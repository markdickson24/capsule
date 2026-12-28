// Pure decisions behind Relive it, the tap-through playback of an opened
// capsule. No react-native imports.
import type { MainAction } from './capsuleScreen';

export type Playable = { id: string; uploader_id: string; uploaded_at: string; taken_at?: string | null; mediaType: 'photo' | 'video' };

/** When an item was taken, else when it was added: older items and picked videos have no date. */
export function momentOf(item: Playable): string {
  return item.taken_at && !Number.isNaN(Date.parse(item.taken_at)) ? item.taken_at : item.uploaded_at;
}

/** Oldest first; ties by id, so the order never depends on the input's. */
export function playbackOrder<T extends Playable>(items: T[]): T[] {
  return [...items].sort((a, b) =>
    Date.parse(momentOf(a)) - Date.parse(momentOf(b))
    || Date.parse(a.uploaded_at) - Date.parse(b.uploaded_at)
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Page numbers: TITLE is -1, items are 0..count-1, the end page is `count`. */
export const TITLE = -1;
export const nextPage = (page: number, count: number): number => Math.min(page + 1, count);
export const prevPage = (page: number): number => Math.max(page - 1, TITLE);

/** What is kept on the device for one person and one capsule. */
export type ReliveState = { at: { id: string; index: number } | null; watched: boolean };
export const NEW_RELIVE: ReliveState = { at: null, watched: false };

/** Anything malformed is treated as never started. */
export function parseRelive(raw: string | null): ReliveState {
  try {
    const { at, watched } = JSON.parse(raw ?? '');
    if (typeof watched !== 'boolean') return NEW_RELIVE;
    if (at === null) return { at, watched };
    if (typeof at.id !== 'string' || !Number.isInteger(at.index) || at.index < 0) return NEW_RELIVE;
    return { at: { id: at.id, index: at.index }, watched };
  } catch {
    return NEW_RELIVE;
  }
}

/** Same object back when nothing changes. Once watched, position is no longer kept. */
export function reachedPage(s: ReliveState, page: number, items: { id: string }[]): ReliveState {
  // An empty list has no end to reach, so it can't count as watched.
  if (s.watched || page <= TITLE || items.length === 0) return s;
  if (page >= items.length) return { at: null, watched: true };
  const { id } = items[page];
  if (s.at?.id === id && s.at.index === page) return s;
  return { at: { id, index: page }, watched: false };
}

/** Where Keep going lands: by id, else the saved index clamped to the list; null = never started. */
export function resumeIndex(s: ReliveState, items: { id: string }[]): number | null {
  const { at } = s;
  if (!at || items.length === 0) return null;
  const i = items.findIndex(item => item.id === at.id);
  return i >= 0 ? i : Math.min(at.index, items.length - 1);
}

/** The white button while there is something left to watch; null once watched or with no items. */
export function reliveAction(s: ReliveState, items: { id: string }[]): MainAction | null {
  if (s.watched || items.length === 0) return null;
  const base = { kind: 'relive', disabled: false, icon: 'play' } as const;
  const i = resumeIndex(s, items);
  return i === null
    ? { ...base, label: 'Relive it' }
    : { ...base, label: 'Keep going', detail: countLabel(i, items.length) };
}

/**
 * Page to show when the list changed under the viewer: follow the id, else the
 * same place, clamped. null = nothing left. Without an id, any page but the
 * title was the end page.
 */
export function pageAfterChange(page: number, currentId: string | null, items: { id: string }[]): number | null {
  if (items.length === 0) return null;
  if (page === TITLE) return TITLE;
  if (currentId === null) return items.length;
  const i = items.findIndex(item => item.id === currentId);
  return i >= 0 ? i : Math.min(page, items.length - 1);
}

// Formatted by hand, like capsuleScreen's dayAndTime: Intl puts narrow spaces in.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const monthDay = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;
// UTC of the local date, so a daylight saving change can't shorten a day.
const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

/** The earliest and latest moment, whatever order the items are in. */
function firstAndLast(items: Playable[]): [Date, Date] | null {
  const times = items.map(item => Date.parse(momentOf(item))).filter(t => !Number.isNaN(t));
  if (times.length === 0) return null;
  return [
    new Date(times.reduce((a, b) => Math.min(a, b))),
    new Date(times.reduce((a, b) => Math.max(a, b))),
  ];
}

/** "Friday, 10:47 PM"; "Jul 17, 10:47 PM" when a weekday alone could mean two days. */
export function momentLabel(iso: string, items: Playable[]): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const span = firstAndLast(items);
  const long = span !== null && dayNumber(span[1]) - dayNumber(span[0]) > 6;
  const h = d.getHours();
  const time = `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  return `${long ? monthDay(d) : WEEKDAYS[d.getDay()]}, ${time}`;
}

/** "Jul 17 to 19" · "Jul 30 to Aug 2" · "Jul 17"; years only when not this year. */
export function daySpan(items: Playable[], now: number): string {
  const span = firstAndLast(items);
  if (!span) return '';
  const [from, to] = span;
  const thisYear = new Date(now).getFullYear();
  const year = (d: Date) => (from.getFullYear() === thisYear && to.getFullYear() === thisYear ? '' : `, ${d.getFullYear()}`);
  if (dayNumber(from) === dayNumber(to)) return `${monthDay(from)}${year(from)}`;
  if (from.getFullYear() !== to.getFullYear()) return `${monthDay(from)}${year(from)} to ${monthDay(to)}${year(to)}`;
  const end = from.getMonth() === to.getMonth() ? `${to.getDate()}` : monthDay(to);
  return `${monthDay(from)} to ${end}${year(to)}`;
}

/** "41 of 148" for the item at `index`. */
export const countLabel = (index: number, total: number): string => `${grouped(index + 1)} of ${grouped(total)}`;

export const memoriesLabel = (n: number): string => `${grouped(n)} ${n === 1 ? 'memory' : 'memories'}`;

export const endTitle = (n: number): string => (n === 1 ? 'That’s the only one' : `That’s all ${grouped(n)}`);

/** Counts the people who took them, not the capsule's members. */
export function endLine(items: Playable[], title: string): string {
  const n = new Set(items.map(item => item.uploader_id)).size;
  return `From ${grouped(n)} ${n === 1 ? 'person' : 'people'} at ${title}`;
}

/** Up to four items for the end page's prints, spread over the whole list, first and last included. */
export function endPrints<T>(items: T[]): T[] {
  if (items.length <= 4) return items;
  return [0, 1, 2, 3].map(i => items[Math.round((i * (items.length - 1)) / 3)]);
}
