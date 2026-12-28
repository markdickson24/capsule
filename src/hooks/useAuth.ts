import { useState, useEffect, useCallback, useRef } from 'react';
import { Session } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { cache } from '../lib/cache';
import { blockStore } from '../lib/blocks';
import { pendingJoinStash } from '../lib/pendingJoinStash';
import { shareIntentStash } from '../lib/shareIntentStash';
import { setSentryUser, reportError } from '../lib/sentry';
import { uploadQueue } from '../lib/uploadQueue';
import { resetSharedCovers } from '../lib/sharedCovers';
import { clearWidgetStore } from '../../modules/expo-live-activity/widgetStore';
import { resetCachedFetchState } from './useCachedFetch';
import { fromAuthEvent, fromGetSession, LaunchAnswer } from '../lib/launchSession';

/** How long a launch waits before saying it can't connect. */
const SLOW_AFTER_MS = 6000;

export function useAuth() {
  // On web, `sessionStore` has already done a synchronous localStorage read at
  // module load. Use that as the initial value and skip the loading spinner
  // entirely — Supabase's getSession()/onAuthStateChange can hang on web while
  // _initialize() waits on a token refresh, and the spinner would never clear.
  const initial = sessionStore.get();
  const [session, setSession] = useState<Session | null>(initial);
  // False while "no session" may only mean "not restored yet". Gates what would
  // wipe widgets and Live Activities.
  const [sessionKnown, setSessionKnown] = useState(initial !== null);
  const [slow, setSlow] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const asking = useRef<Promise<void> | null>(null);
  // No timeout to Welcome: a slow or offline restore is not a sign-out.
  const loading = Platform.OS !== 'web' && !sessionKnown && !gaveUp;

  const apply = useCallback((answer: LaunchAnswer<Session> | undefined) => {
    if (!answer) return;
    const s = answer.session;
    sessionStore.set(s);
    setSession(s);
    setSessionKnown(true);
    // Attach the user (id only) to Sentry so events are grouped per user;
    // cleared to null on sign-out. Runs on every real session update.
    setSentryUser(s?.user.id ?? null);
  }, []);

  // Also the Try again button. One call at a time: auth-js can hold its lock for
  // ~30s, and further calls would only queue behind it.
  const retry = useCallback(() => {
    asking.current ??= supabase.auth.getSession()
      .then(({ data, error }) => apply(fromGetSession(data.session, error)))
      .catch(err => reportError(err, { where: 'useAuth.getSession' }))
      .finally(() => { asking.current = null; });
    return asking.current;
  }, [apply]);

  // Shows the sign-in screens without touching the stored session, which may
  // still be restored later.
  const showSignIn = useCallback(() => setGaveUp(true), []);

  useEffect(() => {
    const slowTimer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);

    retry();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // A restore that only succeeds later arrives as TOKEN_REFRESHED alone.
      const restored = event === 'TOKEN_REFRESHED' && !sessionStore.get();
      apply(fromAuthEvent(event, session));
      if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || restored) {
        // Warm the block list so content is filtered before screens mount.
        if (session) blockStore.refresh();
      }
      if (event === 'SIGNED_OUT') {
        cache.clear();
        blockStore.clear();
        // A shared/handed-off device: don't let the next signed-in user drain
        // this user's stashed join link or shared-media intent.
        pendingJoinStash.clear();
        shareIntentStash.clear();
        // Same shared-device concern as the stashes above, for two more
        // pieces of module-level state that don't scope themselves to a
        // session on their own — see the "real defense" identity checks in
        // each module (uploadQueue.runTask's userId check, useCachedFetch's
        // fetchOnce userId check) for why this clearing is defense-in-depth
        // rather than the only thing standing between users' data. Clears
        // this user's queued/failed upload tiles + dedup caches, and drops
        // any in-flight useCachedFetch request so it can't write this
        // user's data into the (not user-scoped) shared cache after the
        // next user has already signed in.
        uploadQueue.reset();
        resetCachedFetchState();
        // The widgets show capsule titles and covers outside the app.
        resetSharedCovers();
        clearWidgetStore().catch(err => reportError(err, { where: 'useAuth.clearWidgetStore' }));
        // If the user didn't trigger this (Sign Out button / account deletion),
        // mark the boot so WelcomeScreen can show a "session expired" banner.
        if (!sessionStore.consumeIntentionalSignOut()) {
          sessionStore.markSessionExpired();
        }
      }
    });

    return () => {
      clearTimeout(slowTimer);
      subscription.unsubscribe();
    };
  }, [apply, retry]);

  return { session, loading, sessionKnown, slow: slow && !sessionKnown, retry, showSignIn };
}
