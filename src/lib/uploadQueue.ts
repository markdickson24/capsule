import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { supabase, getFreshAccessToken } from './supabase';
import { sessionStore } from './sessionStore';
import { randomUUID } from './uuid';
import { cache } from './cache';
import { destinationCache } from './destinationCache';
import { toast } from './toast';
import { resizeForUpload, makeGridThumbnail } from './imageResize';
import { reportError } from './sentry';
import {
  isMediaDuplicateError, isPhotoLimitError, isRlsError, isStorageDuplicateError,
  refusalForCapsule, uploadBatchToast, type UploadRefusal,
} from './mediaErrors';
import { createUploadStore, type StoredUpload, type Uploaded, type UploadedFile } from './uploadStore';
import { STORAGE_UPLOAD_LIMIT_BYTES, videoCompressionPlan, videoRetryPlan } from './videoCompression';
import { validTakenAt } from './takenAt';
import { compressVideo, probeVideo } from '../../modules/expo-video-stitcher';

// Background media-upload queue. The optimistic-UI backbone: callers enqueue
// and navigate away immediately; screens render pending tasks as local-URI
// tiles (via useUploadTasks) while a single sequential worker uploads in the
// background.
//
// Durable and idempotent: on native every task and its file are saved first
// (uploadStore), and the task id is the media row id and names its storage
// objects, so any attempt can be repeated after a kill, a timeout or a lost
// response. A local file goes only once its row is confirmed or the user
// dismisses it. Storage objects are never deleted.

export type { UploadRefusal };

export type UploadTask = {
  /** Also the media row's id. */
  id: string;
  // The signed-in user's id at enqueue. A task only ever runs under it (shared
  // devices: B must never upload or see A's files).
  userId: string;
  capsuleId: string;
  uri: string;
  mediaType: 'photo' | 'video';
  altUri?: string;
  caption?: string;
  takenAt?: string;
  mimeType: string;
  status: 'uploading' | 'failed';
  /** With status 'failed': the server said no. */
  refusal?: UploadRefusal;
  /** ms epoch: waits for the capsule's start date. */
  notBefore?: number;
};

export type UploadEntry = {
  capsuleId: string;
  uri: string;
  mediaType: 'photo' | 'video';
  altUri?: string;
  caption?: string;
  takenAt?: string;
  mimeType?: string;
  notBefore?: number;
};

const SAVE_FAILED = 'Couldn’t save this on your phone. Free up some space and try again.';

// Native errors quote file paths, which can carry the user's file names.
function withoutPaths(err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  return new Error(message.replace(/(?:(?:file|content|ph):\/\/|\/(?:var|private|Users)\/)[^\s'"]*/g, '<path>'));
}

// An unencoded plain path (some share-intent files) is not a URI copyAsync takes.
const asFileUri = (uri: string) => (uri.startsWith('/') ? `file://${encodeURI(uri)}` : uri);

const store = Platform.OS !== 'web' && FileSystem.documentDirectory
  ? createUploadStore({
      kv: AsyncStorage,
      root: `${FileSystem.documentDirectory}pending-uploads/`,
      fs: {
        copy: (from, to) => FileSystem.copyAsync({ from: asFileUri(from), to }),
        move: (from, to) => FileSystem.moveAsync({ from, to }),
        exists: async uri => (await FileSystem.getInfoAsync(uri)).exists,
        remove: uri => FileSystem.deleteAsync(uri, { idempotent: true }),
        mkdir: dir => FileSystem.makeDirectoryAsync(dir, { intermediates: true }),
      },
      report: (err, extra) => reportError(withoutPaths(err), { where: 'uploadStore', extra }),
    })
  : null;

type Task = UploadTask & { reencode: boolean; uploaded: Uploaded };

let tasks: Task[] = [];
let working = false;
// Counters for the drain toast, by task id so a retry or late success corrects them.
let batchAdded = 0;
const failedIds = new Set<string>();
const fullIds = new Set<string>();
const closedIds = new Set<string>();
const goneIds = new Set<string>();

// One running transfer per task. It outlives the loop's time budget and applies
// its own result when it settles; a retry rejoins it instead of sending twice.
type Attempt = { promise: Promise<void>; timeouts: number };
const attempts = new Map<string, Attempt>();
// Ids saved or dismissed this launch: nothing may bring them back.
const finished = new Set<string>();

// Dedup for multi-capsule fan-out (same local file enqueued for N capsules):
// keyed by the local uri, so the real upload only happens once per unique file
// per batch; later occurrences are a bucket-side storage.copy(). Cleared when
// the queue drains so a later batch doesn't copy from a stale key.
type CachedUpload = UploadedFile & { ext: string };
const mainUploadCache = new Map<string, CachedUpload>();
const altUploadCache = new Map<string, CachedUpload>();
const thumbUploadCache = new Map<string, CachedUpload>();
// Bumped on every clear, so an upload that straddles one can't repopulate a
// cache that now belongs to a later batch (or another user).
let cacheGeneration = 0;
function clearDedupCaches() {
  cacheGeneration += 1;
  mainUploadCache.clear();
  altUploadCache.clear();
  thumbUploadCache.clear();
}
// Per-capsule done/total since that capsule's queue was last empty — drives
// the aggregate progress bar on CapsuleDetail.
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

const currentUserId = () => sessionStore.get()?.user?.id;

function patch(id: string, change: Partial<Task>) {
  tasks = tasks.map(t => (t.id === id ? { ...t, ...change } : t));
}

function drop(task: Task) {
  tasks = tasks.filter(t => t.id !== task.id);
  clearProgressIfDrained(task.capsuleId);
  for (const ids of [failedIds, fullIds, closedIds, goneIds]) ids.delete(task.id);
}

function add(next: Task[]) {
  tasks = [...tasks, ...next];
  for (const t of next) (progressByCapsule[t.capsuleId] ??= { done: 0, total: 0 }).total += 1;
}

function invalidateMedia(capsuleId: string) {
  // All together (see CLAUDE.md): signed URLs alone leave the old row list.
  cache.invalidate('capsules', `capsule:${capsuleId}`, `media:${capsuleId}`, `signedUrls:${capsuleId}`);
}

// A failed write here must not fail the upload: the ids make a repeat harmless.
async function persist(task: Task, change: (r: StoredUpload) => StoredUpload) {
  try {
    await store?.update(task.userId, task.id, change);
  } catch (err) {
    reportError(withoutPaths(err), { where: 'uploadQueue.persist', extra: { capsuleId: task.capsuleId } });
  }
}

async function forgetStored(userId: string, id: string) {
  try {
    await store?.remove(userId, id);
  } catch (err) {
    // The record stays; the next launch repeats the upload, which is a no-op.
    reportError(withoutPaths(err), { where: 'uploadQueue.remove' });
  }
}

// Thrown to stop an attempt that was dismissed or whose user signed out.
const STOP = Symbol('stop');

function assertStillWanted(task: Task) {
  if (finished.has(task.id) || currentUserId() !== task.userId) throw STOP;
}

// An "already exists" answer is success: the key is this task's own.
async function uploadFile(task: Task, storageKey: string, uri: string, mimeType: string): Promise<number> {
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    const arrayBuffer = await response.arrayBuffer();
    const { error } = await supabase.storage
      .from('capsule-media')
      .upload(storageKey, arrayBuffer, { contentType: mimeType });
    if (error && !isStorageDuplicateError(error)) throw new Error(error.message);
    return arrayBuffer.byteLength;
  }
  const fileInfo = await FileSystem.getInfoAsync(uri);
  const accessToken = await getFreshAccessToken();
  assertStillWanted(task); // the token may belong to whoever signed in since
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
    if (!isStorageDuplicateError(detail)) {
      throw new Error(detail ? `Storage ${result.status}: ${detail}` : `Storage ${result.status}`);
    }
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
  uri: string, mediaType: 'photo' | 'video', mimeType: string, reencode: boolean
): Promise<{ uri: string; mimeType: string }> {
  if (mediaType === 'video') return prepareVideo(uri, mimeType, reencode);
  const resizedUri = await resizeForUpload(uri, reencode && /jpe?g|heic|heif/i.test(mimeType));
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

async function prepareVideo(uri: string, mimeType: string, reencode: boolean): Promise<{ uri: string; mimeType: string }> {
  if (Platform.OS === 'web') return { uri, mimeType };
  let prepared = { uri, mimeType };
  try {
    const probe = await probeVideo(uri);
    const info = await FileSystem.getInfoAsync(uri);
    const sizeBytes = info.exists ? (info as any).size ?? 0 : 0;
    const plan = probe ? videoCompressionPlan(probe, sizeBytes, reencode) : null;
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
    reportError(withoutPaths(err), { where: 'uploadQueue.prepareVideo' });
  }
  const finalSize = await fileSize(prepared.uri);
  if (finalSize > STORAGE_UPLOAD_LIMIT_BYTES) {
    throw new Error(`Video too large to upload (${Math.round(finalSize / (1024 * 1024))} MB)`);
  }
  return prepared;
}

// A full-size video frame is ~900 KB; resized like a photo's grid thumbnail it
// is under 100 KB. If only the resize fails the raw frame is used: without a
// thumbnail_key every viewer downloads and decodes the video to draw its cell.
async function makeVideoThumbnail(videoUri: string): Promise<{ uri: string; mimeType: string }> {
  const frame = await VideoThumbnails.getThumbnailAsync(videoUri, { time: 0 });
  try {
    return await makeGridThumbnail(frame.uri);
  } catch (err) {
    reportError(err, { where: 'uploadQueue.makeVideoThumbnail' });
    return { uri: frame.uri, mimeType: 'image/jpeg' };
  }
}

// Multi-capsule fan-out shortcut: if `sourceUri` was already uploaded once in
// this batch, duplicate the object with a bucket-side copy — zero device bytes.
// The key is `<capsuleId>/<name>.<ext>`, the same on every attempt.
async function copyOrUpload(
  task: Task,
  cacheMap: Map<string, CachedUpload>,
  sourceUri: string,
  name: string,
  produce: () => Promise<{ uri: string; mimeType: string }>,
): Promise<CachedUpload> {
  const cached = cacheMap.get(sourceUri);
  if (cached) {
    const key = `${task.capsuleId}/${name}.${cached.ext}`;
    const { error } = await supabase.storage.from('capsule-media').copy(cached.key, key);
    if (!error || isStorageDuplicateError(error)) return { key, size: cached.size, ext: cached.ext };

    // A copy has to READ the source, and under surprise mode (ON BY DEFAULT)
    // nobody can read a locked capsule's objects, so storage answers "Object not
    // found". The copy is only a bandwidth optimisation: upload instead, and
    // drop the entry so the rest of the batch doesn't retry a doomed copy.
    cacheMap.delete(sourceUri);
    reportError(new Error(`storage.copy fell back to upload: ${error.message}`), {
      where: 'uploadQueue.copyOrUpload',
      extra: { capsuleId: task.capsuleId, sourceKey: cached.key },
    });
  }
  const generationAtStart = cacheGeneration;
  assertStillWanted(task);
  const prepared = await produce();
  assertStillWanted(task);
  const ext = prepared.mimeType.split('/').pop()?.replace('jpeg', 'jpg') ?? 'jpg';
  const key = `${task.capsuleId}/${name}.${ext}`;
  const size = await uploadFile(task, key, prepared.uri, prepared.mimeType);
  const entry: CachedUpload = { key, size, ext };
  if (cacheGeneration === generationAtStart) cacheMap.set(sourceUri, entry);
  return entry;
}

/** One file of a task: skipped if an earlier attempt already got it there. */
async function sendPart(
  task: Task,
  part: keyof Uploaded,
  cacheMap: Map<string, CachedUpload>,
  sourceUri: string,
  produce: () => Promise<{ uri: string; mimeType: string }>,
): Promise<UploadedFile> {
  const done = task.uploaded[part];
  if (done) {
    cacheMap.set(sourceUri, { ...done, ext: done.key.split('.').pop()! });
    return done;
  }
  const name = part === 'main' ? task.id : `${task.id}_${part}`;
  const { key, size } = await copyOrUpload(task, cacheMap, sourceUri, name, produce);
  task.uploaded[part] = { key, size };
  await persist(task, r => ({ ...r, uploaded: { ...r.uploaded, [part]: { key, size } } }));
  return { key, size };
}

async function transfer(task: Task): Promise<void> {
  assertStillWanted(task);
  const wantsAlt = !!task.altUri && task.mediaType === 'photo';

  // Main + alt run concurrently. Both must land: the local files are deleted
  // once the row is in, so a skipped alt would be gone for good. allSettled so
  // the attempt isn't over while one of them is still sending.
  const results = await Promise.allSettled([
    sendPart(task, 'main', mainUploadCache, task.uri, () =>
      prepareForUpload(task.uri, task.mediaType, task.mimeType, task.reencode)
    ),
    wantsAlt
      ? sendPart(task, 'alt', altUploadCache, task.altUri!, () =>
          prepareForUpload(task.altUri!, 'photo', 'image/jpeg', task.reencode)
        )
      : Promise.resolve(null),
  ]);
  const [mainResult, altResult] = results;
  if (mainResult.status === 'rejected') throw mainResult.reason;
  if (altResult.status === 'rejected') throw altResult.reason;
  const main = mainResult.value;
  const alt = altResult.value;

  // Grid thumbnail, generated from the LOCAL file (no network):
  //  - video: a frame, so no member's device has to download+decode the remote
  //    video just to draw a grid cell. Native only — VideoThumbnails has no
  //    web implementation.
  //  - photo: a small JPEG, so the grid never goes through Supabase's render
  //    API, which bills per distinct origin image (see makeGridThumbnail).
  // Best-effort: a failure leaves thumbnail_key null and fetchPhotos falls
  // back (on-device frame for video, the full-size photo for photos).
  let thumb: UploadedFile | null = null;
  const produceThumb =
    task.mediaType === 'video'
      ? (Platform.OS !== 'web' ? () => makeVideoThumbnail(task.uri) : null)
      : () => makeGridThumbnail(task.uri);
  if (produceThumb) {
    try {
      thumb = await sendPart(task, 'thumb', thumbUploadCache, task.uri, produceThumb);
    } catch (err) {
      if (err === STOP) throw err;
    }
  }

  const takenAt = validTakenAt(task.takenAt);
  assertStillWanted(task); // last check: after this the row exists
  const { error } = await supabase.from('media').insert({
    id: task.id,
    capsule_id: task.capsuleId,
    uploader_id: task.userId,
    storage_key: main.key,
    alt_storage_key: alt?.key ?? null,
    thumbnail_key: thumb?.key ?? null,
    media_type: task.mediaType,
    size_bytes: main.size,
    caption: task.caption?.trim() || null,
    // No date, no key: the same insert older builds send.
    ...(takenAt && { taken_at: takenAt }),
  });
  if (error && !isMediaDuplicateError(error)) throw Object.assign(new Error(error.message), { code: error.code });
}

type Outcome =
  | { kind: 'saved' }
  | { kind: 'refused'; refusal: UploadRefusal }
  | { kind: 'wait'; notBefore: number }
  | { kind: 'stop' }
  | { kind: 'error'; error: unknown };

async function runAttempt(task: Task): Promise<Outcome> {
  try {
    try {
      await transfer(task);
      return { kind: 'saved' };
    } catch (error) {
      if (error === STOP) throw error;
      assertStillWanted(task);
      if (!isPhotoLimitError(error) && !isRlsError(error)) return { kind: 'error', error };

      // The limit trigger and RLS run before the primary key check, so a row
      // whose response was lost can be refused on the retry. Look for it first.
      const { data: row } = await supabase.from('media').select('id').eq('id', task.id).maybeSingle();
      assertStillWanted(task);
      if (row) return { kind: 'saved' };
      if (isPhotoLimitError(error)) return { kind: 'refused', refusal: 'full' };

      const { data: capsule, error: lookupError } = await supabase
        .from('capsules')
        .select('id, status, contribution_start_at, contribution_lock_at')
        .eq('id', task.capsuleId)
        .maybeSingle();
      assertStillWanted(task);
      const why = lookupError ? null : refusalForCapsule(capsule, Date.now());
      if (!why) return { kind: 'error', error };
      return 'refusal' in why
        ? { kind: 'refused', refusal: why.refusal }
        : { kind: 'wait', notBefore: why.notBefore };
    }
  } catch (error) {
    return error === STOP ? { kind: 'stop' } : { kind: 'error', error };
  }
}

/** Every state change of an attempt happens here, once, whenever it settles. */
async function settle(task: Task, attempt: Attempt, outcome: Outcome) {
  const current = attempts.get(task.id) === attempt;
  if (current) attempts.delete(task.id);
  if (finished.has(task.id)) return;

  if (outcome.kind === 'saved') {
    // Applies even from a superseded attempt: the row is in.
    finished.add(task.id);
    const present = tasks.some(t => t.id === task.id);
    drop(task);
    invalidateMedia(task.capsuleId);
    if (present && currentUserId() === task.userId) {
      batchAdded += 1;
      const p = progressByCapsule[task.capsuleId];
      if (p) p.done += 1;
      notify();
    }
    await forgetStored(task.userId, task.id);
  } else if (!current) {
    return; // a newer attempt decides
  } else if (currentUserId() !== task.userId) {
    drop(task); // signed out: stays stored, no tile, no toast, no report
  } else if (outcome.kind === 'refused') {
    const { refusal } = outcome;
    failedIds.delete(task.id);
    if (tasks.some(t => t.id === task.id)) {
      ({ full: fullIds, closed: closedIds, gone: goneIds })[refusal].add(task.id);
      patch(task.id, { status: 'failed', refusal });
      invalidateMedia(task.capsuleId);
    }
    await persist(task, r => ({ ...r, refusal }));
  } else if (outcome.kind === 'wait') {
    const { notBefore } = outcome;
    failedIds.delete(task.id);
    patch(task.id, { status: 'uploading', notBefore });
    await persist(task, r => ({ ...r, notBefore }));
  } else if (outcome.kind === 'error') {
    // Surface the failure — a media upload silently dying is a real data-loss
    // report. The tile stays visible/retryable regardless.
    reportError(withoutPaths(outcome.error), {
      where: 'uploadQueue.runTask',
      extra: { capsuleId: task.capsuleId, mediaType: task.mediaType },
    });
    if (tasks.some(t => t.id === task.id)) {
      failedIds.add(task.id);
      patch(task.id, { status: 'failed' });
    }
  }
  notify();
  // A timed-out attempt can settle while the loop is idle.
  if (!working) {
    if (outcome.kind !== 'error') flush();
    work();
  }
}

function start(task: Task): Attempt {
  const attempt: Attempt = { promise: Promise.resolve(), timeouts: 0 };
  attempts.set(task.id, attempt);
  attempt.promise = runAttempt(task)
    .then(outcome => settle(task, attempt, outcome))
    .catch(err => reportError(withoutPaths(err), { where: 'uploadQueue.settle' }));
  return attempt;
}

// Hard ceiling on a single upload task. RN network primitives (web `fetch`,
// native `FileSystem.uploadAsync`) never time out on a dead connection —
// they can hang indefinitely. work() is a single sequential loop, so one
// hung task means `working` never flips back to false and every future
// upload app-wide silently queues behind it forever, with no failed/retry
// UI to recover from (only a force-quit does). This forces every task to
// either finish or fail within 3 minutes so the loop always keeps moving. The
// transfer itself can't be cancelled; its attempt stays and settles later.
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

async function saveGoneToPhotos() {
  const userId = currentUserId();
  const gone = tasks.filter(t => t.userId === userId && t.refusal === 'gone');
  try {
    const MediaLibrary: typeof import('expo-media-library') = require('expo-media-library');
    const { granted } = await MediaLibrary.requestPermissionsAsync(true);
    if (!granted) {
      toast.error('Allow Capsule to add to Photos, then try again.', { label: 'Try again', onPress: saveGoneToPhotos });
      return;
    }
    const saved = new Set<string>(); // one shot may sit in several tasks
    for (const task of gone) {
      for (const uri of [task.uri, task.altUri]) {
        if (!uri || saved.has(uri)) continue;
        await MediaLibrary.saveToLibraryAsync(uri);
        saved.add(uri);
      }
    }
    for (const task of gone) uploadQueue.dismiss(task.id);
    toast.show('Saved to Photos');
  } catch (err) {
    reportError(withoutPaths(err), { where: 'uploadQueue.saveGone' });
    toast.error('Couldn’t save to Photos. Try again.', { label: 'Save', onPress: saveGoneToPhotos });
  }
}

// A deleted capsule has no screen to show its tiles on, so offer the way out here.
function showGoneToast() {
  const n = tasks.filter(t => t.refusal === 'gone').length;
  if (n === 0 || Platform.OS === 'web') return;
  toast.error(`A capsule was removed before ${n} ${n === 1 ? 'item was' : 'items were'} added`, {
    label: 'Save',
    onPress: saveGoneToPhotos,
  });
}

function flush() {
  const summary = uploadBatchToast(batchAdded, failedIds.size, fullIds.size, closedIds.size);
  if (summary) (summary.failed ? toast.error : toast.show)(summary.message);
  if (goneIds.size > 0) showGoneToast();
  batchAdded = 0;
  for (const ids of [failedIds, fullIds, closedIds, goneIds]) ids.clear();
}

// Wake the loop for tasks waiting on a capsule's start date.
let wakeTimer: ReturnType<typeof setTimeout> | undefined;
let watchingAppState = false;
function scheduleWake() {
  clearTimeout(wakeTimer);
  const times = tasks.filter(t => t.status === 'uploading' && t.notBefore).map(t => t.notBefore!);
  if (times.length === 0) return;
  wakeTimer = setTimeout(work, Math.min(Math.max(0, Math.min(...times) - Date.now()), 2 ** 31 - 1));
  // Timers sleep with the app.
  if (!watchingAppState) {
    watchingAppState = true;
    AppState.addEventListener('change', state => { if (state === 'active') work(); });
  }
}

async function work() {
  if (working) return;
  working = true;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const task = tasks.find(t => t.status === 'uploading' && !(t.notBefore && t.notBefore > Date.now()));
    if (!task) break;

    const attempt = attempts.get(task.id) ?? start(task);
    try {
      const timeoutMs = task.mediaType === 'video' ? VIDEO_TASK_TIMEOUT_MS : TASK_TIMEOUT_MS;
      await withTimeout(attempt.promise, timeoutMs, 'Upload timed out');
    } catch (e) {
      // Budget spent. The attempt is kept and still applies its own result.
      attempt.timeouts += 1;
      if (attempts.get(task.id) === attempt && tasks.some(t => t.id === task.id)) {
        reportError(e, {
          where: 'uploadQueue.runTask',
          extra: { capsuleId: task.capsuleId, mediaType: task.mediaType },
        });
        patch(task.id, { status: 'failed' });
        failedIds.add(task.id);
      }
    }
    notify();
  }

  working = false;

  // Queue drained (failed tiles may remain — they're visible and retryable).
  flush();
  clearDedupCaches();
  scheduleWake();
}

function toTask(r: StoredUpload): Task {
  return {
    id: r.id,
    userId: r.userId,
    capsuleId: r.capsuleId,
    uri: store!.uriOf(r.file),
    altUri: r.altFile ? store!.uriOf(r.altFile) : undefined,
    mediaType: r.mediaType,
    caption: r.caption,
    takenAt: r.takenAt,
    mimeType: r.mimeType,
    reencode: r.reencode,
    notBefore: r.notBefore,
    refusal: r.refusal,
    status: r.refusal ? 'failed' : 'uploading',
    uploaded: { ...r.uploaded },
  };
}

export const uploadQueue = {
  /**
   * Save the items and start the worker. Resolves 'saved' once they would
   * survive an app kill, 'memory' when they won't (web, or `orMemory` after a
   * failed save). Rejects with a user-facing message if they were not accepted:
   * the caller must then keep the media.
   */
  async enqueue(entries: UploadEntry[], { orMemory = false } = {}): Promise<'saved' | 'memory'> {
    if (entries.length === 0) return 'saved';
    const userId = currentUserId();
    if (!userId) throw new Error('You’re signed out. Sign in and try again.');
    let next: Task[] = entries.map(e => ({
      id: randomUUID(),
      userId,
      capsuleId: e.capsuleId,
      uri: e.uri,
      mediaType: e.mediaType,
      altUri: e.altUri,
      caption: e.caption,
      takenAt: e.takenAt,
      mimeType: e.mimeType ?? (e.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
      // Only library and share items arrive with a mimeType; those carry GPS.
      reencode: e.mimeType !== undefined,
      notBefore: e.notBefore,
      status: 'uploading',
      uploaded: {},
    }));

    let saved = false;
    if (store) {
      try {
        next = (await store.add(next)).map(toTask);
        saved = true;
      } catch (err) {
        reportError(withoutPaths(err), { where: 'uploadQueue.enqueue', extra: { count: entries.length } });
        if (!orMemory) throw new Error(SAVE_FAILED);
      }
    }
    // Signed out while saving: the records wait for that user's next launch.
    if (currentUserId() !== userId) {
      if (saved) return 'saved';
      throw new Error('You’re signed out. Sign in and try again.');
    }
    // A concurrent resume may have loaded them already.
    add(next.filter(t => !tasks.some(u => u.id === t.id)));
    notify();
    work();
    return saved ? 'saved' : 'memory';
  },

  /** Load what an earlier run (or sign-in) left unfinished, and carry on. */
  async resume(userId: string): Promise<void> {
    if (!store) return;
    let records: StoredUpload[];
    try {
      records = await store.load(userId);
    } catch (err) {
      reportError(withoutPaths(err), { where: 'uploadQueue.resume' });
      return;
    }
    if (currentUserId() !== userId) return;
    tasks = tasks.filter(t => t.userId === userId);
    add(records.map(toTask).filter(t => !finished.has(t.id) && !tasks.some(u => u.id === t.id)));
    notify();
    showGoneToast();
    work();
  },

  /**
   * Sign-out (useAuth's SIGNED_OUT branch). Clears memory only, so a departed
   * user's tiles never render for the next one; their stored items wait for
   * them. Running attempts are left to finish or stop on their own user check,
   * and are rejoined if the same user signs back in. `working` is left alone so
   * a second loop can't race the first.
   */
  reset() {
    tasks = [];
    clearDedupCaches();
    for (const id of Object.keys(progressByCapsule)) delete progressByCapsule[id];
    batchAdded = 0;
    for (const ids of [failedIds, fullIds, closedIds, goneIds]) ids.clear();
    clearTimeout(wakeTimer);
    destinationCache.clear(); // capsule titles, saved for queueing without signal
    notify();
  },

  /** Account deletion: every stored record and file of that user. */
  async forget(userId: string): Promise<void> {
    for (const t of tasks) if (t.userId === userId) finished.add(t.id);
    tasks = tasks.filter(t => t.userId !== userId);
    notify();
    await store?.forget(userId);
  },

  retry(id: string) {
    const task = tasks.find(t => t.id === id);
    if (!task || task.status !== 'failed') return;
    // Rejoin a still-running attempt, unless it has already used two budgets:
    // then it is hung, and a second one is safe (same id and keys).
    if ((attempts.get(id)?.timeouts ?? 0) >= 2) attempts.delete(id);
    for (const ids of [failedIds, fullIds, closedIds, goneIds]) ids.delete(id);
    if (task.refusal) persist(task, r => ({ ...r, refusal: undefined }));
    patch(id, { status: 'uploading', refusal: undefined, notBefore: undefined });
    notify();
    work();
  },

  /** The user gave the item up: its record and file go, and no row is written. */
  dismiss(id: string) {
    const task = tasks.find(t => t.id === id);
    if (!task) return;
    finished.add(id); // a running attempt sees this before it inserts
    attempts.delete(id);
    drop(task);
    notify();
    forgetStored(task.userId, id);
  },

  /** How many items of the current user are not saved yet. */
  pendingCount(): number {
    const userId = currentUserId();
    return tasks.filter(t => t.userId === userId).length;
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
