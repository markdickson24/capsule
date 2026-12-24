// Which picture a capsule shows: the owner's cover, else (opened only) its
// newest photo, else none and the caller draws the gradient.
// No react-native or supabase imports: tested by coverChoice.test.ts under plain tsx.
import type { SignedCover } from './capsuleCover';

export type CoverSource = { id: string; owner_id: string; cover_key: string | null; status: string };

export function ownerCoverKey(row: CoverSource, blocked: ReadonlySet<string>): string | null {
  return blocked.has(row.owner_id) ? null : row.cover_key;
}

export function needsPhotoCover(row: CoverSource, blocked: ReadonlySet<string>): boolean {
  return row.status === 'unlocked' && !ownerCoverKey(row, blocked);
}

/** By capsule id. `signed` is by storage key, `photos` by capsule id. */
export function chooseCovers(
  rows: CoverSource[],
  signed: ReadonlyMap<string, SignedCover>,
  photos: Readonly<Record<string, SignedCover>>,
  blocked: ReadonlySet<string>,
): Record<string, SignedCover> {
  const out: Record<string, SignedCover> = {};
  for (const row of rows) {
    const key = ownerCoverKey(row, blocked);
    // Surprise mode: a locked capsule never gets a member's photo.
    const cover = (key ? signed.get(key) : undefined)
      ?? (row.status === 'unlocked' ? photos[row.id] : undefined);
    if (cover) out[row.id] = cover;
  }
  return out;
}
