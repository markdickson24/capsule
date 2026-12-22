// Pure Profile screen logic (see docs/superpowers/specs/2026-12-21-profile-redesign-design.md).
// No react-native imports: tested by profileTimeline.test.ts under plain tsx.
import { ringStatus, toHomeCapsule } from './homeCapsules';

const STALE_AFTER = 15 * 60 * 1000;
const TILE_MAX = 3;
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** One of my joined capsules (`archived_at` comes from my member row). */
export type ProfileCapsuleRow = {
  id: string;
  title: string;
  status: string;
  unlock_at: string;
  unlock_mode: string;
  contribution_start_at: string | null;
  created_at: string;
  unlocked_at: string | null;
  archived_at: string | null;
  owner_id?: string;
  cover_key?: string | null;
};

/** The owner's cover and who chose it, where there is one. */
type Cover = { coverKey?: string; ownerId?: string };
const coverOf = (r: ProfileCapsuleRow): Cover =>
  r.cover_key ? { coverKey: r.cover_key, ownerId: r.owner_id } : {};

export type OpenedCapsule = { id: string; title: string; openedAt: string; coverKey?: string; ownerId?: string };

export type SealedChoice =
  | { kind: 'dated'; id: string; title: string; targetAt: string; coverKey?: string; ownerId?: string }
  | { kind: 'together'; id: string; title: string; coverKey?: string; ownerId?: string };

export type SealedCardModel = {
  title: string;
  subtitle: string | null;
  countdown: string | null;
  caption: string | null;
};

export type MediaRow = {
  id: string;
  uploader_id: string | null;
  media_type: string;
  storage_key: string;
  thumbnail_key: string | null;
  uploaded_at: string;
};

export type TilePick = { id: string; key: string; isVideo: boolean; uploaderId: string | null };
export type Tile = TilePick & { url: string };
/** What one opened capsule has loaded: its total media count and signed tiles. */
export type SectionMedia = { total: number | null; tiles: Tile[] };

export type MosaicLayout = 'large-left' | 'three' | 'two' | 'one';

export type TimelineSection = {
  id: string;
  title: string;
  count: number | null;
  /** Month heading; null when an earlier section already carries it. */
  heading: string | null;
  layout: MosaicLayout;
  tiles: Tile[];
};

const ms = (iso: string | null) => (iso ? new Date(iso).getTime() : NaN);

/** When it opened. A proximity unlock_at is a placeholder, so it is never used. */
function openedAt(row: ProfileCapsuleRow): string {
  return row.unlocked_at ?? (row.unlock_mode === 'proximity' ? row.created_at : row.unlock_at);
}

/** Timeline order: newest first, archived ones included. */
export function openedCapsules(rows: ProfileCapsuleRow[]): OpenedCapsule[] {
  return rows
    .filter(r => r.status === 'unlocked')
    .map(r => ({ id: r.id, title: r.title, openedAt: openedAt(r), ...coverOf(r) }))
    .sort((a, b) => ((ms(b.openedAt) || 0) - (ms(a.openedAt) || 0)) || a.id.localeCompare(b.id));
}

/** The soonest dated locked capsule, else a proximity one, else null. */
export function chooseSealed(rows: ProfileCapsuleRow[], now: number): SealedChoice | null {
  const locked = rows
    .filter(r => r.status !== 'unlocked' && !r.archived_at)
    .map(r => toHomeCapsule(
      // contribution_start_at is dropped: this card always counts to the unlock, not the start.
      {
        ...r, contribution_start_at: null, contribution_lock_at: null, owner_id: '', description: null,
        owner_preview_locked: false, role: 'viewer', owner: null, capsule_members: [], cover_key: null,
      },
      { mediaCount: null, cover: null },
      now,
    ));

  const dated = locked
    .filter(c => c.phase === 'countdown' && !Number.isNaN(ms(c.targetAt)))
    .sort((a, b) => (ms(a.targetAt) - ms(b.targetAt)) || a.id.localeCompare(b.id))[0];
  const cover = (id: string) => coverOf(rows.find(r => r.id === id)!);
  if (dated) return { kind: 'dated', id: dated.id, title: dated.title, targetAt: dated.targetAt!, ...cover(dated.id) };

  const together = locked
    .filter(c => c.phase === 'together')
    .sort((a, b) => (ms(b.createdAt) - ms(a.createdAt)) || a.id.localeCompare(b.id))[0];
  return together ? { kind: 'together', id: together.id, title: together.title, ...cover(together.id) } : null;
}

/** `count` is null when unknown. */
export function sealedCard(choice: SealedChoice, count: number | null, now: number): SealedCardModel {
  const { title } = choice;
  if (choice.kind === 'together') {
    return { title, subtitle: "Opens when you're all together", countdown: null, caption: null };
  }
  const subtitle = count === null ? null
    : count === 0 ? 'No memories yet'
    : `${count} ${count === 1 ? 'memory' : 'memories'} sealed`;
  const countdown = ringStatus(
    { phase: 'countdown', targetAt: choice.targetAt } as Parameters<typeof ringStatus>[0], now,
  ).label;
  return { title, subtitle, countdown, caption: ms(choice.targetAt) > now ? 'to open' : null };
}

/** Newest visible items. Photos without a thumbnail use the original; such videos are skipped. */
export function pickTiles(items: MediaRow[], blocked: ReadonlySet<string>): TilePick[] {
  return items
    .filter(m => !(m.uploader_id && blocked.has(m.uploader_id)))
    .filter(m => !!m.thumbnail_key || m.media_type === 'photo')
    .sort((a, b) => ((ms(b.uploaded_at) || 0) - (ms(a.uploaded_at) || 0)) || a.id.localeCompare(b.id))
    .slice(0, TILE_MAX)
    .map(m => ({
      id: m.id,
      key: m.thumbnail_key ?? m.storage_key,
      isVideo: m.media_type === 'video',
      uploaderId: m.uploader_id,
    }));
}

/** `threeIndex` counts the 3-item sections above this one. */
export function mosaicLayout(tileCount: number, threeIndex: number): MosaicLayout {
  if (tileCount >= 3) return threeIndex % 2 === 0 ? 'large-left' : 'three';
  return tileCount === 2 ? 'two' : 'one';
}

/** Sections for the capsules loaded so far (a prefix of `opened`). */
export function buildSections(
  opened: OpenedCapsule[],
  media: Record<string, SectionMedia>,
  blocked: ReadonlySet<string>,
  now: number,
  /** Signed owner covers by storage key. */
  covers: Record<string, { url: string; cacheKey: string }> = {},
): TimelineSection[] {
  const thisYear = new Date(now).getFullYear();
  const out: TimelineSection[] = [];
  let lastMonth = '';
  let threes = 0;
  for (const c of opened) {
    const loaded = media[c.id];
    const tiles = loaded?.tiles.filter(t => !(t.uploaderId && blocked.has(t.uploaderId))).slice(0, TILE_MAX);
    if (!tiles?.length) continue;
    // The owner's cover leads the mosaic. It takes a photo's place, so a
    // section never changes shape when the cover finishes loading.
    const cover = c.coverKey ? covers[c.coverKey] : undefined;
    if (cover) {
      tiles[0] = { id: `cover:${c.id}`, key: cover.cacheKey, url: cover.url, isVideo: false, uploaderId: c.ownerId ?? null };
    }
    const d = new Date(c.openedAt);
    const year = d.getFullYear();
    const month = `${year}-${d.getMonth()}`;
    out.push({
      id: c.id,
      title: c.title,
      count: loaded.total,
      heading: month === lastMonth || Number.isNaN(year) ? null
        : year === thisYear ? MONTHS[d.getMonth()] : `${MONTHS[d.getMonth()]} ${year}`,
      layout: mosaicLayout(tiles.length, threes),
      tiles,
    });
    lastMonth = month;
    if (tiles.length >= 3) threes++;
  }
  return out;
}

/** `null` = the friends query failed, which must not read as "no friends". */
export function friendsLabel(count: number | null): string {
  if (!count) return 'Friends';
  return `${count} ${count === 1 ? 'friend' : 'friends'}`;
}

export function visibleFriends<T extends { id: string }>(friends: T[] | null, blocked: ReadonlySet<string>): T[] | null {
  return friends && friends.filter(f => !blocked.has(f.id));
}

/** Refetch on focus? Never loaded, older than the app's cache TTL, or the countdown ran out. */
export function isStale(loadedAt: number | null, sealedTargetAt: string | null, now: number): boolean {
  if (loadedAt === null || now - loadedAt > STALE_AFTER) return true;
  return ms(sealedTargetAt) <= now;
}
