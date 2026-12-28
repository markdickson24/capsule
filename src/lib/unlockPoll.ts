/** When Home should next refetch to catch a capsule flipping to unlocked. */
type PollRow = { status: string; unlock_mode: string; unlock_at: string; archived_at?: string | null };

const RETRY = 15_000;
const HORIZON = 24 * 60 * 60 * 1000;
// Past this the cron isn't merely late (a 'both' capsule can wait for ever).
const GIVE_UP = 5 * 60 * 1000;

/** Ms until the next refresh, or null if nothing is worth waiting for. */
export function nextUnlockCheck(rows: PollRow[], now: number): number | null {
  let next: number | null = null;
  for (const r of rows) {
    if (r.status === 'unlocked' || r.unlock_mode === 'proximity' || r.archived_at) continue;
    const until = new Date(r.unlock_at).getTime() - now;
    // NaN (a bad date) fails both comparisons.
    if (!(until <= HORIZON && until >= -GIVE_UP)) continue;
    const delay = until > 1000 ? until + 1000 : RETRY;
    if (next === null || delay < next) next = delay;
  }
  return next;
}
