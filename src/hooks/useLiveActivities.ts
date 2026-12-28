import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { supabase } from '../lib/supabase';
import { reportError } from '../lib/sentry';
import { useTheme } from '../context/ThemeContext';
import { uploadQueue } from '../lib/uploadQueue';
import { blockStore } from '../lib/blocks';
import { sharedOwnerCover } from '../lib/sharedCovers';
import {
  desiredActivities,
  liveActivityStartConfig,
  liveActivityState,
  reconcileActivities,
  type LiveActivityCapsuleRow,
} from '../lib/liveActivityPlan';
import {
  isLiveActivitySupported,
  startLiveActivity,
  updateLiveActivity,
  endLiveActivity,
  listActiveLiveActivities,
} from '../../modules/expo-live-activity';

const DEFAULT_ACCENT = '#FC6A5B';

// A reconcile pass is a handful of small round-trips (one capsule list fetch,
// one native listActive(), a count query per in-window capsule) — nowhere
// near uploadQueue's 3-minute file-upload budget, but the same risk applies:
// RN's network primitives don't time out a dead connection on their own, and
// `runningRef` only resets in `finally`. If any single await never settles,
// `finally` never runs, the guard stays stuck `true` for the rest of the app
// session, and every future foreground silently no-ops with nothing in
// Sentry to explain it. Mirrors uploadQueue.ts's `withTimeout`/`TASK_TIMEOUT_MS`
// (not exported there, so duplicated locally rather than growing its surface).
const RECONCILE_TIMEOUT_MS = 30_000;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  // If `promise` itself later rejects after the timeout has already won the
  // race, nobody else is listening to it — swallow that here so it can't
  // surface as an unhandled promise rejection.
  promise.catch(() => {});
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// expo-modules-core surfaces ActivityKit's NSError as a CodedError whose
// message carries the localized description.
function isNotForegroundError(err: unknown): boolean {
  return err instanceof Error && /not foreground/i.test(err.message);
}

// The mounted hook's reconcile, for callers outside it.
const reconcileListeners = new Set<() => void>();

/** Ends a deleted or archived capsule's card. Never rejects. */
export async function endCapsuleLiveActivity(capsuleId: string): Promise<void> {
  if (Platform.OS !== 'ios' || !isLiveActivitySupported()) return;
  try {
    await endLiveActivity(capsuleId, true);
  } catch (err) {
    reportError(err, { where: 'useLiveActivities.endCapsule', extra: { capsuleId } });
  }
  // A pass already in flight may have read the capsule before it went and would
  // start or update the card again; reconcile() reruns after it.
  reconcileListeners.forEach(listener => listener());
}

/**
 * Keeps iOS Live Activities in sync with the capsules that are currently open
 * for photos. Runs a reconcile pass on mount, on every foreground, and
 * whenever the signed-in user or the block list changes.
 *
 * `undefined` = the session isn't known yet, so nothing is touched; `null` =
 * signed out, so every card is ended.
 *
 * There is deliberately no push-to-start: an activity appears the first time
 * the app runs inside a capsule's contribution window. Once started, iOS ticks
 * the countdown itself. It does NOT dismiss a stale card: one past its
 * deadline shows "time's up" until a pass here ends it.
 */
export function useLiveActivities(userId: string | null | undefined) {
  const { accentColor } = useTheme();
  // Read the live accent color inside reconcile without making it a dependency
  // (a color change shouldn't trigger a reconcile pass).
  const accentRef = useRef(accentColor);
  accentRef.current = accentColor;

  const runningRef = useRef(false);
  // A request that arrived mid-pass (often the block list landing at launch).
  const againRef = useRef(false);
  // Bumped every time a new pass actually begins (i.e. clears the runningRef
  // guard above). `withTimeout` below does not cancel an abandoned `runPass`
  // — RN has no AbortController wired through the Supabase client or the
  // native module, so a timed-out pass keeps running in the background and
  // may still reach its native calls after `finally` has already reset
  // `runningRef` and let a fresh pass start. Two concurrent `start()` calls
  // for the same capsule can both pass the native module's unserialized
  // check-then-act and both create an activity — a duplicate lock-screen
  // card, exactly what `runningRef` exists to prevent. Each pass snapshots
  // the generation at start and re-checks it before every native call inside
  // the loops below; if a newer pass has since taken over, the abandoned
  // pass stops instead of proceeding. Mirrors uploadQueue.ts's
  // `cacheGeneration` guard against its own non-cancelling `withTimeout`.
  const generationRef = useRef(0);

  const reconcile = useCallback(async () => {
    if (Platform.OS !== 'ios') return;
    if (!isLiveActivitySupported()) return;
    // Ending every card while the session is still loading would be wrong.
    if (userId === undefined) return;
    // ActivityKit rejects start() off the foreground ("Target is not
    // foreground" — REACT-NATIVE-3, the app's top Sentry issue). The mount
    // effect was already gated, but the upload-drain subscriber below wasn't,
    // and uploads routinely finish after the user has left the app. Gating
    // here covers every caller; the foreground listener reruns the pass.
    if (AppState.currentState !== 'active') return;
    // A reconcile pass is a few round-trips; overlapping passes (foreground
    // event landing while the mount pass is still in flight) would double-start.
    if (runningRef.current) { againRef.current = true; return; }
    runningRef.current = true;
    const myGeneration = ++generationRef.current;
    // Checked after each await, before its error is looked at: iOS suspends the
    // app when backgrounded, and an abandoned pass's in-flight requests then
    // fail on resume with "Network request failed" (REACT-NATIVE-P). That is
    // nothing to report, and the pass has nothing left to do.
    const abandoned = () => generationRef.current !== myGeneration;

    const runPass = async () => {
      // No special-cased sign-out branch: with no userId, `rows` simply stays
      // empty, so `desiredActivities` returns [] and `reconcileActivities`
      // routes every currently-running activity into `toEnd` — the exact same
      // code path a normal "nothing desired anymore" pass takes. This is what
      // ends a stale lock-screen card the instant the user signs out, instead
      // of leaving someone else's capsule showing until the user removes it.
      let rows: LiveActivityCapsuleRow[] = [];

      if (userId) {
        // Mirrors HomeScreen's capsule query shape: capsule_members is the
        // membership gate, capsules is embedded. joined_at not null excludes
        // pending invites, which shouldn't put anything on a lock screen.
        const { data, error } = await supabase
          .from('capsule_members')
          .select(
            'live_activity_override, role, capsules(id, title, status, created_at, contribution_start_at, contribution_lock_at, unlock_at, live_activity_enabled, unlock_mode, owner_id, cover_key)'
          )
          .eq('user_id', userId)
          .not('joined_at', 'is', null)
          // Archive is per-member ("hide from my feed", migration
          // 20260711150000) — a member who archived a capsule has explicitly
          // said they don't want it prominent, so it must not appear on the
          // most prominent surface the app has (the lock screen). Every other
          // consumer of archived_at (Home, CapsuleDetail) already respects it.
          .is('archived_at', null);
        if (abandoned()) return;

        if (error || !data) {
          if (error) reportError(error, { where: 'useLiveActivities.fetch' });
          return;
        }

        rows = data
          .map((r: any) =>
            r.capsules
              ? ({ ...r.capsules, live_activity_override: r.live_activity_override, role: r.role } as LiveActivityCapsuleRow)
              : null
          )
          .filter(Boolean) as LiveActivityCapsuleRow[];
      }

      const desired = desiredActivities(rows, new Date());
      const active = await listActiveLiveActivities();
      const { toStart, toEnd, alreadyRunning } = reconcileActivities(desired, active);

      for (const capsuleId of toEnd) {
        // A newer pass has taken over (this one was abandoned by a timeout) —
        // stop rather than issue a native call a fresher pass may duplicate.
        if (abandoned()) return;
        // Each capsule is reconciled independently — one rejection here must
        // not abort every other capsule's teardown/start/update for this pass
        // (previously a single outer try/catch meant one failure stopped the
        // whole loop until the next foreground).
        try {
          // immediate=true: an ended-but-not-dismissed activity otherwise
          // lingers on the lock screen for up to 4 hours (.default policy).
          // Every reason a capsule lands in toEnd — signed out, opted out,
          // unlocked, deadline passed — means the card shouldn't linger.
          // Matches CapsuleDetailScreen's opt-out call, which already passes
          // true.
          await endLiveActivity(capsuleId, true);
        } catch (err) {
          if (abandoned()) return;
          reportError(err, { where: 'useLiveActivities.end', extra: { capsuleId } });
        }
      }

      // Keyed by id, not object identity — whether a capsule needs start() or
      // update() must not depend on array reference equality surviving.
      const startIds = new Set(toStart.map(d => d.capsuleId));

      for (const d of [...toStart, ...alreadyRunning]) {
        // Same generation bail-out as the toEnd loop above.
        if (abandoned()) return;
        try {
          // capsule_media_count is a SECURITY DEFINER RPC — required rather
          // than a media(count) embed, because the media SELECT policy hides
          // rows from everyone (owner included) while a surprise-mode capsule
          // is locked, and an embed would silently read 0.
          const { data: countData, error: countError } = await supabase.rpc('capsule_media_count', {
            p_capsule_id: d.capsuleId,
          });
          if (abandoned()) return;
          if (countError) {
            reportError(countError, {
              where: 'useLiveActivities.count',
              extra: { capsuleId: d.capsuleId },
            });
          }
          // Null, not 0: the running card then keeps the number it has.
          const photoCount = typeof countData === 'number' ? countData : null;

          const { count: members, error: memberError } = await supabase
            .from('capsule_members')
            .select('user_id', { count: 'exact', head: true })
            .eq('capsule_id', d.capsuleId)
            .not('joined_at', 'is', null);
          if (abandoned()) return;
          if (memberError) {
            reportError(memberError, {
              where: 'useLiveActivities.count',
              extra: { capsuleId: d.capsuleId },
            });
          }
          // Best-effort: a failed count or cover shouldn't cost the user their
          // countdown.
          const extras = {
            photoCount,
            memberCount: memberError ? null : members ?? null,
            coverFile: userId ? await sharedOwnerCover(userId, d) : null,
          };

          // Re-check right before the native call: the lookups above are
          // awaits during which a newer pass may have taken over.
          if (abandoned()) return;

          if (startIds.has(d.capsuleId)) {
            // The awaits above can span a trip to the background.
            if (AppState.currentState !== 'active') return;
            await startLiveActivity(
              liveActivityStartConfig(d, extras, accentRef.current || DEFAULT_ACCENT)
            );
          } else {
            await updateLiveActivity(d.capsuleId, liveActivityState(d, extras));
          }
        } catch (err) {
          if (abandoned()) return;
          // Backgrounded between the check above and the native call: expected,
          // and the next foreground pass starts it.
          if (isNotForegroundError(err)) return;
          reportError(err, { where: 'useLiveActivities.upsert', extra: { capsuleId: d.capsuleId } });
        }
      }
    };

    try {
      await withTimeout(runPass(), RECONCILE_TIMEOUT_MS, 'Live activity reconcile timed out');
    } catch (err) {
      // A pass abandoned by backgrounding (see the AppState listener) hits the
      // timeout because iOS suspended JS mid-pass, not because anything hung —
      // REACT-NATIVE-4. Only a pass that is still current is worth reporting.
      if (abandoned()) return;
      // Ambient decoration — the user never asked for this in the moment, so
      // failures are reported, never toasted.
      reportError(err, { where: 'useLiveActivities.reconcile' });
    } finally {
      // An abandoned pass must not clear the guard out from under the newer
      // pass that has since taken it.
      if (!abandoned()) {
        runningRef.current = false;
        if (againRef.current) { againRef.current = false; reconcile(); }
      }
    }
  }, [userId]);

  // A new user abandons the last one's pass rather than being dropped behind it.
  useEffect(() => () => {
    generationRef.current++;
    runningRef.current = false;
    againRef.current = false;
  }, [userId]);

  // Mount + whenever the signed-in user changes. Gated on the app actually
  // being foregrounded, mirroring the AppState listener below: a cold launch
  // can happen with the app in the background (a push wake, for instance), and
  // ActivityKit rejects start() off the foreground with "Target is not
  // foreground". Nothing is lost by skipping — the listener below runs the same
  // pass on the next foreground.
  useEffect(() => {
    if (AppState.currentState === 'active') reconcile();
  }, [reconcile]);

  // Foreground: catches a deadline that passed, or a capsule that unlocked,
  // while the app was backgrounded. Same reasoning as CapsuleDetailScreen's
  // AppState listener — realtime events aren't delivered while backgrounded.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        reconcile();
      } else if (state === 'background') {
        // Abandon any in-flight pass: its remaining native calls would be
        // refused off the foreground anyway, and its timeout would otherwise
        // fire on resume and report a hang that never happened. Releasing the
        // guard lets the next foreground start a fresh pass immediately.
        generationRef.current++;
        runningRef.current = false;
        againRef.current = false;
      }
    });
    return () => sub.remove();
  }, [reconcile]);

  useEffect(() => {
    const listener = () => { reconcile(); };
    reconcileListeners.add(listener);
    return () => { reconcileListeners.delete(listener); };
  }, [reconcile]);

  // A blocked owner's cover leaves the card.
  useEffect(() => blockStore.subscribe(() => { reconcile(); }), [reconcile]);

  // Upload-queue drain: photoCount is otherwise stale exactly when a user
  // would glance at their lock screen — right after adding photos. uploadQueue
  // has no dedicated "drained" event, so this derives one from its existing
  // subscribe() pub/sub (notify() fires on every task state change): a drain
  // is the global task list transitioning from non-empty to empty. Reuses
  // the same subscription mechanism useUploadTasks does, no new event system,
  // no polling. runningRef above already prevents this from overlapping a
  // foreground/mount pass.
  useEffect(() => {
    let hadTasks = uploadQueue.getTasks().length > 0;
    return uploadQueue.subscribe(() => {
      const hasTasks = uploadQueue.getTasks().length > 0;
      if (hadTasks && !hasTasks) reconcile();
      hadTasks = hasTasks;
    });
  }, [reconcile]);
}
