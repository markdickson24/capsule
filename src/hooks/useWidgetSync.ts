import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { cache } from '../lib/cache';
import { blockStore } from '../lib/blocks';
import { reportError } from '../lib/sentry';
import { uploadQueue } from '../lib/uploadQueue';
import { signCovers, fetchPhotoCovers } from '../lib/capsuleCover';
import { chooseCovers, needsPhotoCover, ownerCoverKey } from '../lib/coverChoice';
import { ensureSharedCover, resetSharedCovers } from '../lib/sharedCovers';
import { buildWidgetSnapshot, coverFileName, pickWidgetRows, type WidgetRow } from '../lib/widgetSnapshot';
import {
  isWidgetStoreAvailable,
  beginWidgetUser,
  writeWidgetSnapshot,
  clearWidgetStore,
} from '../../modules/expo-live-activity/widgetStore';

const DEBOUNCE_MS = 1000;
// Longer than the Live Activity pass: up to ten covers may need downloading.
const PASS_TIMEOUT_MS = 60_000;

/**
 * One read of my capsules into the widgets' snapshot. `current` turns false
 * once the pass is abandoned or the user changes; nothing is written after that.
 * Any failure to read the list leaves the old snapshot: it is not "no capsules".
 */
async function syncWidgets(userId: string, current: () => boolean): Promise<void> {
  if (!current()) return;
  // First, so another user's data is gone even if the fetch below fails.
  await beginWidgetUser(userId);

  const { data, error } = await supabase
    .from('capsule_members')
    .select('archived_at, role, capsules(id, owner_id, title, status, unlock_at, unlock_mode, contribution_start_at, contribution_lock_at, created_at, unlocked_at, cover_key)')
    .eq('user_id', userId)
    .not('joined_at', 'is', null);
  if (error || !data) {
    if (error) reportError(error, { where: 'useWidgetSync.rows' });
    return;
  }
  if (!current()) return;

  const rows: WidgetRow[] = (data as any[])
    .filter(r => r.capsules)
    .map(r => ({ ...r.capsules, archived_at: r.archived_at, role: r.role }));
  const now = Date.now();
  const picked = pickWidgetRows(rows, now);

  const counts: Record<string, number> = {};
  await Promise.all(picked.map(async row => {
    const { data: count, error: countError } = await supabase.rpc('capsule_media_count', { p_capsule_id: row.id });
    if (countError) reportError(countError, { where: 'useWidgetSync.count' });
    else if (typeof count === 'number') counts[row.id] = count;
  }));
  if (!current()) return;

  const blocked = blockStore.get();
  // chooseCovers and needsPhotoCover keep a locked capsule to its owner's cover.
  const photoIds = picked.filter(r => needsPhotoCover(r, blocked)).map(r => r.id);
  const [signed, photos] = await Promise.all([
    signCovers(picked.flatMap(r => ownerCoverKey(r, blocked) ?? [])),
    photoIds.length ? fetchPhotoCovers(photoIds) : null,
  ]);
  if (!current()) return;

  const coverFiles: Record<string, string> = {};
  const covers = chooseCovers(picked, signed, photos ?? {}, blocked);
  await Promise.all(Object.entries(covers).map(async ([id, cover]) => {
    const file = await ensureSharedCover(userId, id, cover);
    if (file) coverFiles[id] = file;
  }));

  // A running Live Activity can use a cover that isn't in the snapshot.
  const keep = new Set(Object.values(coverFiles));
  for (const row of rows) {
    const key = ownerCoverKey(row, blockStore.get());
    if (key) keep.add(coverFileName(row.id, key));
  }

  const snapshot = buildWidgetSnapshot(rows, { counts, coverFiles }, now);
  if (!current()) return;
  await writeWidgetSnapshot(userId, JSON.stringify(snapshot), [...keep]);
}

/**
 * Keeps the home screen and lock screen widgets' data current. iOS only.
 * `undefined` = the session isn't known yet (do nothing), `null` = signed out
 * (clear: the session may have been lost while the app was closed).
 */
export function useWidgetSync(userId: string | null | undefined): void {
  useEffect(() => {
    if (Platform.OS !== 'ios' || !isWidgetStoreAvailable()) return;
    if (userId === undefined) return;
    if (userId === null) {
      resetSharedCovers();
      clearWidgetStore().catch(err => reportError(err, { where: 'useWidgetSync.clear' }));
      return;
    }

    // All per user: the cleanup abandons whatever is pending for the last one.
    let disposed = false;
    let running = false;
    let again = false;
    let generation = 0;
    let backgrounded = 0;
    let debounce: ReturnType<typeof setTimeout> | undefined;

    async function run() {
      // iOS would suspend the pass and its timeout would fire on resume; the
      // 'active' listener asks again. Not 'inactive' or an unknown launch state.
      if (AppState.currentState === 'background') return;
      // Passes don't overlap: a request during one runs a single pass after it.
      if (running) { again = true; return; }
      running = true;
      const mine = ++generation;
      const backgroundedBefore = backgrounded;
      const current = () => !disposed && mine === generation && sessionStore.get()?.user.id === userId;

      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          syncWidgets(userId!, current),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Widget sync timed out')), PASS_TIMEOUT_MS);
          }),
        ]);
      } catch (err) {
        // A timeout after a trip to the background is iOS suspending JS.
        if (!disposed && backgrounded === backgroundedBefore) reportError(err, { where: 'useWidgetSync.sync' });
      } finally {
        clearTimeout(timer);
        // Abandons a timed-out pass, which is still running and must not write.
        generation++;
        running = false;
        if (again && !disposed) { again = false; request(); }
      }
    }

    function request() {
      clearTimeout(debounce);
      debounce = setTimeout(run, DEBOUNCE_MS);
    }

    request();
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') request();
      else if (state === 'background') backgrounded++;
    });
    const offCapsules = cache.subscribe('capsules', request);
    const offBlocks = blockStore.subscribe(request);
    // Counts are stale right after adding: a drain is the queue going empty.
    let hadTasks = uploadQueue.getTasks().length > 0;
    const offUploads = uploadQueue.subscribe(() => {
      const hasTasks = uploadQueue.getTasks().length > 0;
      if (hadTasks && !hasTasks) request();
      hadTasks = hasTasks;
    });

    return () => {
      disposed = true;
      clearTimeout(debounce);
      appState.remove();
      offCapsules();
      offBlocks();
      offUploads();
    };
  }, [userId]);
}
