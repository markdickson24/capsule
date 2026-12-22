import { AppState, Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { supabase, getFreshAccessToken } from './supabase';
import { sessionStore } from './sessionStore';
import { randomUUID } from './uuid';
import { cache } from './cache';
import { toast } from './toast';
import { resizeForUpload, makeGridThumbnail } from './imageResize';
import { reportError } from './sentry';
import { isPhotoLimitError, uploadBatchToast } from './mediaErrors';
import { STORAGE_UPLOAD_LIMIT_BYTES, videoCompressionPlan, videoRetryPlan } from './videoCompression';
import { compressVideo, probeVideo } from '../../modules/expo-video-stitcher';

// Background media-upload queue. The optimistic-UI backbone: callers enqueue
// and navigate away immediately; screens render pending tasks as local-URI
// tiles (via useUploadTasks) while a single sequential worker uploads in the
// background. Failures stay in the list as retryable tiles — success removes
// the task and invalidates the capsule's media caches so the next fetch picks
// up the real row. A batch-completion toast fires when the queue drains
// (ToastHost is global, so it reaches the user wherever they navigated to).

export type UploadTask = {
  id: string;
  // The signed-in user's id at the moment this task was enqueued. On a
  // shared device, `tasks` is module-level state that is not itself scoped
  // to a session — this is what lets runTask refuse to execute a task under
  // a DIFFERENT session than the one that queued it (e.g. user A enqueues,
  // signs out, user B signs in and taps Retry on A's leftover tile). See the
  // ownership check in runTask.
  userId: string;
  capsuleId: string;
  uri: string;
  mediaType: 'photo' | 'video';
  altUri?: string;
  caption?: string;
  mimeType: string;
  status: 'uploading' | 'failed';
};

export type UploadEntry = {
  capsuleId: string;
  uri: string;
  mediaType: 'photo' | 'video';
  altUri?: string;
  caption?: string;
  mimeType?: string;
};

let tasks: UploadTask[] = [];
let working = false;
// Counters for the drain toast; reset each time the queue goes idle→active.
let batchAdded = 0;
let batchFailed = 0;
// Tasks dropped because the capsule hit its photo cap (not retryable).
let batchLimitHit = 0;
// Dedup for multi-capsule fan-out (same local file enqueued for N capsules,
// e.g. PreviewScreen's multi-select "Add to Capsule"): keyed by the SOURCE
// local uri, so the real upload only happens once per unique file per batch;
// every later occurrence is a bucket-side storage.copy() instead of
// re-uploading the same bytes. Three separate maps (main photo/video, dual
// alt, video thumbnail) since each is a distinct derived object per source
// uri. Cleared when the queue fully drains (see work()) so a later,
// unrelated batch doesn't copy from a stale/unrelated key.
type CachedUpload = { key: string; size: number; ext: string };
const mainUploadCache = new Map<string, CachedUpload>();
const altUploadCache = new Map<string, CachedUpload>();
const thumbUploadCache = new Map<string, CachedUpload>();
// Bumped every time the three caches above are cleared — the drain point at
// the end of work(), and uploadQueue.reset() (called on sign-out). copyOrUpload()
// snapshots this before starting an upload and only writes its result into
// the cache if the generation hasn't moved on — so a late-resolving upload
// that straddles a drain-clear (see the TASK_TIMEOUT_MS note in work()) or a
// sign-out can't repopulate a cache that's since been reset for an unrelated
// later batch (or a different user).
let cacheGeneration = 0;
// Per-capsule done/total since that capsule's queue was last empty — drives
// the aggregate progress bar on CapsuleDetail. Cleared when the capsule's
// last task leaves the queue.
const progressByCapsule: Record<string, { done: number; total: number }> = {};

function clearProgressIfDrained(capsuleId: string) {
  if (!tasks.some(t => t.capsuleId === capsuleId)) {
    delete progressByCapsule[capsuleId];
  }
}

const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

// Distinguishes runTask's ownership-mismatch abort (see below) from a real
// upload failure, so work()'s catch block can drop the task silently instead
// of surfacing it as a retryable "failed" tile that would still be a
// departed user's local file rendered to whoever is now signed in.
const UPLOAD_TASK_OWNER_MISMATCH = 'UPLOAD_TASK_OWNER_MISMATCH';

async function uploadFile(storageKey: string, uri: string, mimeType: string): Promise<number> {
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    const arrayBuffer = await response.arrayBuffer();
    const { error } = await supabase.storage
      .from('capsule-media')
      .upload(storageKey, arrayBuffer, { contentType: mimeType });
    if (error) throw new Error(error.message);
    return arrayBuffer.byteLength;
  }
  const fileInfo = await FileSystem.getInfoAsync(uri);
  const accessToken = await getFreshAccessToken();
  const result = await FileSystem.uploadAsync(
    `${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/capsule-media/${storageKey}`,
    uri,
    {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!,
        'Content-Type': mimeType,
      },
    }
  );
  if (result.status < 200 || result.status >= 300) {
    // The body is storage-api's JSON ({ statusCode, error, message }). The
    // bare status alone left every 400 undiagnosable in Sentry
    // (REACT-NATIVE-E): expired token, RLS rejection and bad key all looked
    // identical.
    const detail = (result.body ?? '').slice(0, 300);
    throw new Error(detail ? `Storage ${result.status}: ${detail}` : `Storage ${result.status}`);
  }
  return fileInfo.exists ? (fileInfo as any).size ?? 0 : 0;
}

// Library/share-intent photos otherwise upload at full device resolution —
// 5-10x the bytes of the in-app camera path for no visual gain at display
// size. Resize output is always JPEG when it actually runs (ImageManipulator's
// default save format), so the mimeType is bumped alongside the uri; if the
// photo is already small enough, resizeForUpload is a no-op and the original
// mimeType is kept. Videos go through prepareVideo.
async function prepareForUpload(
  uri: string, mediaType: 'photo' | 'video', mimeType: string
): Promise<{ uri: string; mimeType: string }> {
  if (mediaType === 'video') return prepareVideo(uri, mimeType);
  const resizedUri = await resizeForUpload(uri);
  if (resizedUri === uri) return { uri, mimeType };
  return { uri: resizedUri, mimeType: 'image/jpeg' };
}

// Storage rejects objects over the project upload limit (50 MB) with 413
// EntityTooLarge (REACT-NATIVE-E). Library videos used to upload untouched, and
// a 4K clip passes that in seconds; dual-camera recordings run ~60 MB/min. Re-
// encode to 1080p at a bitrate sized to fit (src/lib/videoCompression.ts).
// Runs inside copyOrUpload's produce(), so a multi-capsule fan-out encodes once.
// A failed encode falls back to the original; anything still over the limit
// fails here instead of spending the user's data on a doomed upload.
async function fileSize(uri: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(uri);
  return info.exists ? (info as any).size ?? 0 : 0;
}

async function prepareVideo(uri: string, mimeType: string): Promise<{ uri: string; mimeType: string }> {
  if (Platform.OS === 'web') return { uri, mimeType };
  let prepared = { uri, mimeType };
  try {
    const probe = await probeVideo(uri);
    const info = await FileSystem.getInfoAsync(uri);
    const sizeBytes = info.exists ? (info as any).size ?? 0 : 0;
    const plan = probe ? videoCompressionPlan(probe, sizeBytes) : null;
    if (plan) {
      const compressedUri = await compressVideo(uri, plan.maxDimension, plan.videoBitrate);
      if (compressedUri) {
        prepared = { uri: compressedUri, mimeType: 'video/mp4' };
        // The encoder's average bitrate is a target, not a cap; high-motion
        // footage can overshoot well past the budget (REACT-NATIVE-M). One
        // corrective pass from the ORIGINAL at a bitrate scaled by the overshoot.
        const firstSize = await fileSize(compressedUri);
        const retry = firstSize > STORAGE_UPLOAD_LIMIT_BYTES
          ? videoRetryPlan(plan.videoBitrate, firstSize)
          : null;
        if (retry) {
          const retryUri = await compressVideo(uri, retry.maxDimension, retry.videoBitrate);
          if (retryUri) {
            FileSystem.deleteAsync(compressedUri, { idempotent: true }).catch(() => {});
            prepared = { uri: retryUri, mimeType: 'video/mp4' };
          }
        }
      }
    }
  } catch (err) {
    reportError(err, { where: 'uploadQueue.prepareVideo' });
  }
  const finalSize = await fileSize(prepared.uri);
  if (finalSize > STORAGE_UPLOAD_LIMIT_BYTES) {
    throw new Error(`Video too large to upload (${Math.round(finalSize / (1024 * 1024))} MB)`);
  }
  return prepared;
}

// Multi-capsule fan-out shortcut: if `sourceUri` was already uploaded once in
// this batch (tracked in `cacheMap`), duplicate the existing storage object
// with a bucket-side copy — zero device bytes — instead of re-running
// `produce()` (resize + real upload) again. The storage INSERT RLS policy
// validates the destination path's own capsule membership, so a copy is
// permitted for exactly the capsules the caller could upload to directly.
async function copyOrUpload(
  cacheMap: Map<string, CachedUpload>,
  sourceUri: string,
  capsuleId: string,
  produce: () => Promise<{ uri: string; mimeType: string }>,
): Promise<CachedUpload> {
  const cached = cacheMap.get(sourceUri);
  if (cached) {
    const key = `${capsuleId}/${randomUUID()}.${cached.ext}`;
    const { error } = await supabase.storage.from('capsule-media').copy(cached.key, key);
    if (!error) return { key, size: cached.size, ext: cached.ext };

    // A copy has to READ the source, and the capsule-media SELECT policy is
    //   status = 'unlocked' OR (role in (owner,contributor) AND NOT owner_preview_locked)
    // so under surprise mode — ON BY DEFAULT — nobody can read a locked
    // capsule's objects, not even the uploader. RLS makes the row invisible, so
    // storage answers 400 "Object not found" and the whole task used to fail.
    // Multi-selecting into two capsules where the first is a locked
    // surprise-mode capsule is the common case, not an edge case.
    //
    // Earlier reasoning here only checked the INSERT policy ("a copy is
    // permitted for exactly the capsules the caller could upload to directly"),
    // which is true of the destination and irrelevant to the source.
    //
    // The copy is only ever a bandwidth optimisation, so degrade to the thing it
    // optimises rather than failing the upload. Drop the cache entry first: if
    // the source is unreadable it will stay unreadable for the rest of this
    // batch, and retrying a doomed copy per task just adds a round-trip each.
    // This also covers any other reason a source can vanish (capsule deleted
    // mid-batch, object removed by a cleanup).
    cacheMap.delete(sourceUri);
    reportError(new Error(`storage.copy fell back to upload: ${error.message}`), {
      where: 'uploadQueue.copyOrUpload',
      extra: { capsuleId, sourceKey: cached.key },
    });
  }
  // Snapshot before the (possibly long-running / timed-out) upload so a
  // late write below can detect a drain that happened while it was in flight.
  const generationAtStart = cacheGeneration;
  const prepared = await produce();
  const ext = prepared.mimeType.split('/').pop()?.replace('jpeg', 'jpg') ?? 'jpg';
  const key = `${capsuleId}/${randomUUID()}.${ext}`;
  const size = await uploadFile(key, prepared.uri, prepared.mimeType);
  const entry: CachedUpload = { key, size, ext };
  // Only cache the result if no drain happened while this upload was in
  // flight — otherwise this would repopulate a Map that was just cleared for
  // an unrelated later batch, and a colliding uri there would wrongly hit
  // this stale entry.
  if (cacheGeneration === generationAtStart) {
    cacheMap.set(sourceUri, entry);
  }
  return entry;
}

async function runTask(task: UploadTask): Promise<void> {
  const session = sessionStore.get();
  if (!session) throw new Error('Not signed in');

  // The real defense for the shared-device case (holds even if the queue is
  // never cleared on sign-out — see resetUploadQueue): a task only ever runs
  // under the identity that enqueued it. Without this, a stale/failed tile
  // left behind by a departed user could be retried — or a still-queued task
  // could simply execute later — under a DIFFERENT, currently-signed-in
  // user's bearer token, uploading that departed user's private local file
  // and attributing it (`uploader_id`) to whoever is signed in now. Checked
  // BEFORE any network call (upload/copy) or `getFreshAccessToken()`, and
  // `session` is snapshotted once here and reused below for `uploader_id` —
  // so even if the active session changes again while this upload is still
  // in flight, the row is never attributed to anyone but the user who was
  // verified to own this task at the start of the attempt.
  if (session.user.id !== task.userId) {
    throw new Error(UPLOAD_TASK_OWNER_MISMATCH);
  }

  const wantsAlt = !!task.altUri && task.mediaType === 'photo';

  // Main + alt run concurrently — on a cache miss for both, this halves wall
  // time for swappable dual photos; on a cache hit, copies are cheap enough
  // that concurrency costs nothing either way.
  const [main, altEntry] = await Promise.all([
    copyOrUpload(mainUploadCache, task.uri, task.capsuleId, () =>
      prepareForUpload(task.uri, task.mediaType, task.mimeType)
    ),
    wantsAlt
      ? copyOrUpload(altUploadCache, task.altUri!, task.capsuleId, () =>
          prepareForUpload(task.altUri!, 'photo', 'image/jpeg')
        ).catch(() => null) // best-effort: keep the main photo if the alt fails
      : Promise.resolve(null),
  ]);

  const storageKey = main.key;
  const sizeBytes = main.size;
  const altStorageKey = altEntry?.key ?? null;

  // Grid thumbnail, generated from the LOCAL file (no network):
  //  - video: a frame, so no member's device has to download+decode the remote
  //    video just to draw a grid cell. Native only — VideoThumbnails has no
  //    web implementation.
  //  - photo: a small JPEG, so the grid never goes through Supabase's render
  //    API, which bills per distinct origin image (see makeGridThumbnail).
  // Best-effort: a failure leaves thumbnail_key null and fetchPhotos falls
  // back (on-device frame for video, the full-size photo for photos).
  let thumbEntry: CachedUpload | null = null;
  const produceThumb =
    task.mediaType === 'video'
      ? (Platform.OS !== 'web'
          ? async () => {
              const { uri: thumbUri } = await VideoThumbnails.getThumbnailAsync(task.uri, { time: 0 });
              return { uri: thumbUri, mimeType: 'image/jpeg' };
            }
          : null)
      : () => makeGridThumbnail(task.uri);
  if (produceThumb) {
    try {
      thumbEntry = await copyOrUpload(thumbUploadCache, task.uri, task.capsuleId, produceThumb);
    } catch {
      thumbEntry = null;
    }
  }
  const thumbnailKey = thumbEntry?.key ?? null;

  const { error } = await supabase.from('media').insert({
    capsule_id: task.capsuleId,
    uploader_id: session.user.id,
    storage_key: storageKey,
    alt_storage_key: altStorageKey,
    thumbnail_key: thumbnailKey,
    media_type: task.mediaType,
    size_bytes: sizeBytes,
    caption: task.caption?.trim() || null,
  });
  if (error) {
    await cleanupOrphanedUploads([
      { cacheMap: mainUploadCache, sourceUri: task.uri, entry: main },
      ...(altEntry ? [{ cacheMap: altUploadCache, sourceUri: task.altUri!, entry: altEntry }] : []),
      ...(thumbEntry ? [{ cacheMap: thumbUploadCache, sourceUri: task.uri, entry: thumbEntry }] : []),
    ]);
    throw new Error(error.message);
  }
}

// Called when the `media` row insert fails AFTER the storage upload(s) for
// this task already succeeded — without this, the just-uploaded object(s)
// (main/alt/thumb) are never referenced by any row and leak in the bucket
// forever, since dismiss()/retry() never touch storage.
//
// Each entry may be either the object THIS task freshly produced (a real
// upload) or one it merely copied from another task's cached object (see
// copyOrUpload). Deleting the object is safe either way — it's always this
// task's own key, never a shared one (a copy always mints a fresh key). But
// if this task's upload was the one that populated the dedup cache for its
// source uri (i.e. it was the first/producing task, not a copier), that
// cache entry now points at an object we're about to delete — so it must be
// invalidated first, or a later retry/copy in the same batch would try to
// copy from a deleted key and fail. A copying task's own key is never the
// cached entry (copies always mint a new key), so this check is a no-op for
// copiers and correctly leaves the shared cached object untouched.
async function cleanupOrphanedUploads(
  entries: { cacheMap: Map<string, CachedUpload>; sourceUri: string; entry: CachedUpload }[]
) {
  for (const { cacheMap, sourceUri, entry } of entries) {
    if (cacheMap.get(sourceUri)?.key === entry.key) {
      cacheMap.delete(sourceUri);
    }
  }
  try {
    await supabase.storage.from('capsule-media').remove(entries.map(e => e.entry.key));
  } catch {
    // Best-effort — an orphaned blob here is preferable to masking the
    // original insert failure that triggered this cleanup.
  }
}

// Hard ceiling on a single upload task. RN network primitives (web `fetch`,
// native `FileSystem.uploadAsync`) never time out on a dead connection —
// they can hang indefinitely. work() is a single sequential loop, so one
// hung task means `working` never flips back to false and every future
// upload app-wide silently queues behind it forever, with no failed/retry
// UI to recover from (only a force-quit does). This forces every task to
// either finish or fail within 3 minutes so the loop always keeps moving.
const TASK_TIMEOUT_MS = 180_000;
// Videos also spend time re-encoding on-device before the upload starts (up
// to ~a minute for a 2-minute 4K clip on an older iPhone).
const VIDEO_TASK_TIMEOUT_MS = 300_000;

// Only time spent in the foreground counts toward `ms`. iOS suspends JS (and
// its timers) in the background, so a wall-clock timer fired the moment the
// app resumed and failed an upload that was still progressing in its
// background session (REACT-NATIVE-9). The budget exists to catch a dead
// connection, which only foreground time can tell apart from a suspended one.
// (uploadAsync already defaults to a background NSURLSession on iOS, so the
// transfer itself keeps going.)
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let remaining = ms;
  let startedAt = 0;
  let sub: { remove(): void } | undefined;
  const timeout = new Promise<never>((_, reject) => {
    const arm = () => {
      startedAt = Date.now();
      timer = setTimeout(() => reject(new Error(message)), remaining);
    };
    const pause = () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      remaining = Math.max(0, remaining - (Date.now() - startedAt));
    };
    if (Platform.OS === 'web' || AppState.currentState === 'active') arm();
    if (Platform.OS !== 'web') {
      sub = AppState.addEventListener('change', state => {
        if (state === 'active') {
          if (timer === undefined) arm();
        } else {
          pause();
        }
      });
    }
  });
  // If `promise` itself later rejects after the timeout has already won the
  // race, nobody else is listening to it — swallow that here so it can't
  // surface as an unhandled promise rejection.
  promise.catch(() => {});
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
    sub?.remove();
  });
}

async function work() {
  if (working) return;
  working = true;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const task = tasks.find(t => t.status === 'uploading');
    if (!task) break;

    try {
      // NOTE on late resolution: if runTask's underlying network calls are
      // still in flight when the timeout above fires, they are NOT
      // cancelled (no AbortController wired through fetch/uploadAsync
      // here) — they keep running in the background and may still settle
      // after this catch block has already run for `task`.
      //   - A late-succeeding copyOrUpload() may still try to write into the
      //     module-level dedup caches (mainUploadCache/altUploadCache/
      //     thumbUploadCache). A generation counter (cacheGeneration) guards
      //     this: if the write lands within the same batch (no drain
      //     happened yet), it's benign — the entry points at a real uploaded
      //     object, so a later Retry on this task hits the cache and does a
      //     cheap storage.copy() instead of re-uploading. If the write
      //     straddles a drain-clear (queue emptied and caches reset while
      //     this upload was still in flight), the generation has moved on
      //     and copyOrUpload() drops the write instead of repopulating a
      //     cleared Map with a stale entry that an unrelated later batch
      //     could collide with.
      //   - A late-succeeding `media` insert is the one real side effect:
      //     it can leave a real row in the DB for a task the UI is still
      //     showing as failed/retryable. Worst case, a subsequent Retry
      //     re-runs and inserts a second row, i.e. a duplicate photo — not
      //     data loss, and rare (requires the call to complete *just*
      //     after the 3-minute cutoff). Accepted trade-off for this fix's
      //     scope; not guarded further here.
      //   - Either way, none of this touches `tasks`/`batchAdded`/
      //     `batchFailed` — that bookkeeping only happens in this try/catch,
      //     which has already run to completion for `task` by the time any
      //     late resolution arrives, so nothing here double-fires.
      const timeoutMs = task.mediaType === 'video' ? VIDEO_TASK_TIMEOUT_MS : TASK_TIMEOUT_MS;
      await withTimeout(runTask(task), timeoutMs, 'Upload timed out');
      tasks = tasks.filter(t => t.id !== task.id);
      batchAdded += 1;
      const p = progressByCapsule[task.capsuleId];
      if (p) p.done += 1;
      clearProgressIfDrained(task.capsuleId);
      // Both caches together (see CLAUDE.md): invalidating only the signed
      // URLs while media:${id} still caches the old row list isn't enough.
      cache.invalidate(
        'capsules',
        `capsule:${task.capsuleId}`,
        `media:${task.capsuleId}`,
        `signedUrls:${task.capsuleId}`,
      );
    } catch (e) {
      if (e instanceof Error && e.message === UPLOAD_TASK_OWNER_MISMATCH) {
        // Belongs to a session that's no longer the active one (signed out,
        // possibly mid-queue on a shared device). Drop it outright rather
        // than marking it 'failed' — a failed tile is still rendered and
        // retryable, and this local file/thumbnail is someone else's.
        reportError(e, {
          where: 'uploadQueue.runTask.ownerMismatch',
          extra: { capsuleId: task.capsuleId },
        });
        tasks = tasks.filter(t => t.id !== task.id);
        clearProgressIfDrained(task.capsuleId);
        notify();
        continue;
      }
      if (isPhotoLimitError(e)) {
        // The enforce_photo_limit trigger rejected the insert: the capsule is
        // at its owner's cap, so a retry can never succeed. Expected, not a
        // bug (REACT-NATIVE-F): drop the tile and say why in the batch toast
        // instead of reporting it and leaving a "tap to retry" tile.
        tasks = tasks.filter(t => t.id !== task.id);
        batchLimitHit += 1;
        const lp = progressByCapsule[task.capsuleId];
        if (lp) lp.done += 1;
        clearProgressIfDrained(task.capsuleId);
        cache.invalidate('capsules', `capsule:${task.capsuleId}`, `media:${task.capsuleId}`, `signedUrls:${task.capsuleId}`);
        notify();
        continue;
      }
      // Surface the failure — a media upload silently dying is a real
      // data-loss report. The tile stays visible/retryable regardless.
      reportError(e, {
        where: 'uploadQueue.runTask',
        extra: { capsuleId: task.capsuleId, mediaType: task.mediaType },
      });
      tasks = tasks.map(t => t.id === task.id ? { ...t, status: 'failed' as const } : t);
      batchFailed += 1;
    }
    notify();
  }

  working = false;

  // Queue drained (failed tiles may remain — they're visible and retryable).
  const summary = uploadBatchToast(batchAdded, batchFailed, batchLimitHit);
  if (summary) (summary.failed ? toast.error : toast.show)(summary.message);
  batchAdded = 0;
  batchFailed = 0;
  batchLimitHit = 0;
  // Drop the dedup caches now that the batch is fully done — a later,
  // unrelated upload shouldn't copy from a stale key. Bump the generation
  // counter first so any upload still in flight past this point (see the
  // TASK_TIMEOUT_MS note above) skips its cache write instead of
  // repopulating a Map we're about to clear.
  cacheGeneration += 1;
  mainUploadCache.clear();
  altUploadCache.clear();
  thumbUploadCache.clear();
}

export const uploadQueue = {
  /** Add uploads and start the worker. Returns immediately — this is the point. */
  enqueue(entries: UploadEntry[]) {
    if (entries.length === 0) return;
    // Every task is bound to whoever is signed in right now — see the
    // ownership check in runTask. If nobody is signed in there's no identity
    // to attribute the upload to, so there's nothing safe to enqueue.
    const userId = sessionStore.get()?.user?.id;
    if (!userId) return;
    const next: UploadTask[] = entries.map(e => ({
      id: randomUUID(),
      userId,
      capsuleId: e.capsuleId,
      uri: e.uri,
      mediaType: e.mediaType,
      altUri: e.altUri,
      caption: e.caption,
      mimeType: e.mimeType ?? (e.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
      status: 'uploading',
    }));
    tasks = [...tasks, ...next];
    for (const t of next) {
      const p = (progressByCapsule[t.capsuleId] ??= { done: 0, total: 0 });
      p.total += 1;
    }
    notify();
    work();
  },

  /**
   * Clear-on-sign-out half of the shared-device fix (the other half is
   * runTask's per-task ownership check, which is the real defense and holds
   * even if this is ever skipped/forgotten). Called from useAuth's
   * SIGNED_OUT branch alongside cache.clear()/blockStore.clear() etc.
   *
   * Drops every queued/failed tile (so a departed user's local-file
   * thumbnails can never render to the next signed-in user) and the
   * multi-capsule dedup caches (so a later, unrelated upload can't
   * bucket-copy from a key uploaded under the departed user's storage
   * grants). `cacheGeneration` is bumped FIRST, before clearing the maps —
   * same ordering as the drain-clear in work() — so an upload that's still
   * in flight for the departed user can't repopulate a cache entry after
   * it's cleared here.
   *
   * Deliberately leaves `working`/`batchAdded`/`batchFailed` alone: a task
   * already mid-network-call isn't cancellable (no AbortController wired
   * through), so forcing `working` false here would let a second concurrent
   * work() loop start (e.g. triggered by the next user's own enqueue) and
   * race the first over the same `tasks` array. That in-flight task's own
   * ownership check is what keeps it from doing anything unsafe.
   */
  reset() {
    tasks = [];
    for (const key of Object.keys(progressByCapsule)) delete progressByCapsule[key];
    cacheGeneration += 1;
    mainUploadCache.clear();
    altUploadCache.clear();
    thumbUploadCache.clear();
    notify();
  },

  retry(taskId: string) {
    const task = tasks.find(t => t.id === taskId);
    if (!task || task.status !== 'failed') return;
    batchFailed = Math.max(0, batchFailed - 1);
    tasks = tasks.map(t => t.id === taskId ? { ...t, status: 'uploading' as const } : t);
    notify();
    work();
  },

  /** Roll a failed upload back — drop the tile, nothing was persisted. */
  dismiss(taskId: string) {
    const task = tasks.find(t => t.id === taskId);
    tasks = tasks.filter(t => t.id !== taskId);
    if (task) {
      // Mirror retry()'s decrement — a dismissed failure must not still be
      // counted in the drain toast ("1 added · 1 failed" with no failed
      // tile left anywhere to act on).
      if (task.status === 'failed') batchFailed = Math.max(0, batchFailed - 1);
      const p = progressByCapsule[task.capsuleId];
      if (p) p.total = Math.max(0, p.total - 1);
      clearProgressIfDrained(task.capsuleId);
    }
    notify();
  },

  getTasks(capsuleId?: string): UploadTask[] {
    return capsuleId ? tasks.filter(t => t.capsuleId === capsuleId) : tasks;
  },

  getProgress(capsuleId: string): { done: number; total: number } {
    return progressByCapsule[capsuleId] ?? { done: 0, total: 0 };
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
};
