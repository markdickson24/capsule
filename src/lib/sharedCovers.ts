// Copies cover pictures into the App Group, where the widgets and the Live
// Activity can read them. Both sync hooks and the capsule screen go through
// here, so one picture is downloaded once.
import { signCovers, type SignedCover } from './capsuleCover';
import { ownerCoverKey } from './coverChoice';
import { coverFileName } from './widgetSnapshot';
import { blockStore } from './blocks';
import { sessionStore } from './sessionStore';
import { reportError } from './sentry';
import { beginWidgetUser, saveWidgetCover } from '../../modules/expo-live-activity/widgetStore';

// A card is better without its picture than late.
const CARD_COVER_TIMEOUT_MS = 8_000;

// Keyed by user as well as file: a download the last user started must not
// answer for the next one. Emptied on sign-out.
const inFlight = new Map<string, Promise<string | null>>();

const isSignedIn = (userId: string) => sessionStore.get()?.user.id === userId;

/** A download error can quote the signed URL, which must never be logged. */
function reportCoverError(err: unknown, where: string): void {
  const message = err instanceof Error ? err.message : String(err);
  reportError(new Error(message.replace(/https?:\/\/\S+/g, '<url>')), { where });
}

async function save(userId: string, cover: SignedCover, name: string): Promise<string | null> {
  try {
    // Checked right before each native call: the user can change between them.
    if (!isSignedIn(userId)) return null;
    await beginWidgetUser(userId);
    if (!isSignedIn(userId)) return null;
    return (await saveWidgetCover(userId, cover.url, name)) ? name : null;
  } catch (err) {
    reportCoverError(err, 'sharedCovers.save');
    return null;
  }
}

/** The file name once the cover is on disk, else null. */
export function ensureSharedCover(userId: string, capsuleId: string, cover: SignedCover): Promise<string | null> {
  const name = coverFileName(capsuleId, cover.cacheKey);
  const key = `${userId}/${name}`;
  let running = inFlight.get(key);
  if (!running) {
    running = save(userId, cover, name).finally(() => inFlight.delete(key));
    inFlight.set(key, running);
  }
  return running;
}

/**
 * The Live Activity's picture: the owner's cover, or null without one or when
 * the owner is blocked. A failed or slow download still returns the name: the
 * card draws the file if an earlier pass saved it, else the gradient, so a bad
 * connection can't take the picture off a running card.
 */
export async function sharedOwnerCover(
  userId: string,
  activity: { capsuleId: string; ownerId: string; coverKey: string | null },
): Promise<string | null> {
  const key = ownerCoverKey(
    { id: activity.capsuleId, owner_id: activity.ownerId, cover_key: activity.coverKey, status: 'active' },
    blockStore.get(),
  );
  if (!key) return null;

  const file = (async () => {
    const cover = (await signCovers([key])).get(key);
    return cover ? ensureSharedCover(userId, activity.capsuleId, cover) : null;
  })().catch(err => {
    reportCoverError(err, 'sharedCovers.owner');
    return null;
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), CARD_COVER_TIMEOUT_MS); });
  await Promise.race([file, late]).finally(() => clearTimeout(timer));
  return coverFileName(activity.capsuleId, key);
}

export function resetSharedCovers(): void {
  inFlight.clear();
}
