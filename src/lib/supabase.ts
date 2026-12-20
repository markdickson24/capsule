import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';
import { sessionStore } from './sessionStore';
import { reportError } from './sentry';
import { createAuthRetryFetch } from './authRetryFetch';
import type { Database } from '../types/supabase';

// expo-secure-store defaults to WHEN_UNLOCKED, which makes the keychain item
// unreadable while the device is locked — SecureStore then throws
// "User interaction is not allowed", the auth client sees no stored session, and
// the user lands on the Welcome screen as if signed out. Seen in production:
// a getValueWithKeyAsync failure with `screen: Welcome` in the same trace.
//
// The app reads the session precisely when the device tends to be locked: a push
// tap, a Live Activity tap from the lock screen, and the background
// autoRefreshToken timer. AFTER_FIRST_UNLOCK keeps the item readable once the
// device has been unlocked at least once since boot, which is the standard
// accessibility for a session token — it is still protected at rest before that
// first unlock.
//
// ⚠️ Accessibility is fixed WHEN THE ITEM IS WRITTEN, so existing installs keep
// WHEN_UNLOCKED until the session is next written (sign-in, or a token refresh
// while unlocked). This is not a retroactive fix for already-stored sessions.
const SECURE_STORE_OPTS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

const authOptions =
  Platform.OS === 'web'
    ? {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        // PKCE: an auth code is only redeemable by the device that generated
        // and stored the matching code_verifier. A code (or, previously, an
        // implicit-flow access_token/refresh_token) supplied by an attacker
        // over the unauthenticated capsule:// scheme is therefore inert — see
        // useDeepLinks.ts's reset-password branch.
        flowType: 'pkce' as const,
      }
    : {
        storage: {
          getItem: async (key: string) => {
            try {
              return await SecureStore.getItemAsync(key);
            } catch (e) {
              // A read can still fail on an item written before
              // AFTER_FIRST_UNLOCK was set (accessibility is fixed at write
              // time), or on a device that hasn't been unlocked since boot.
              // Returning null degrades to "no session" instead of throwing an
              // unhandled exception through the auth client — same visible
              // outcome, but recoverable and reported rather than a crash.
              reportError(e, { where: 'supabase.secureStore.getItem' });
              return null;
            }
          },
          setItem: (key: string, value: string) =>
            SecureStore.setItemAsync(key, value, SECURE_STORE_OPTS),
          removeItem: (key: string) => SecureStore.deleteItemAsync(key),
        },
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        // PKCE: an auth code is only redeemable by the device that generated
        // and stored the matching code_verifier. A code (or, previously, an
        // implicit-flow access_token/refresh_token) supplied by an attacker
        // over the unauthenticated capsule:// scheme is therefore inert — see
        // useDeepLinks.ts's reset-password branch.
        flowType: 'pkce' as const,
      };

// Native only: web reads its token from sessionStore and getSession() can hang
// there (see the accessToken override below).
const globalOptions =
  Platform.OS === 'web'
    ? {}
    : {
        fetch: createAuthRetryFetch({
          fetch: (input, init) => fetch(input, init),
          currentToken: async (): Promise<string | null> =>
            (await supabase.auth.getSession()).data.session?.access_token ?? null,
          refreshToken: async (): Promise<string | null> =>
            (await supabase.auth.refreshSession()).data.session?.access_token ?? null,
        }),
      };

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: authOptions,
  global: globalOptions,
});

// React Native can't tell the auth client when the app is in front, so drive its
// refresh timer from AppState (Supabase's documented setup). Starting it also
// checks the token immediately on every return to the foreground.
if (Platform.OS !== 'web') {
  const followAppState = (state: string) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  };
  AppState.addEventListener('change', followAppState);
}

// On web, the Supabase auth client's internal _initialize() can hang on a stuck
// token-refresh fetch. Because every supabase.from(...)/storage call routes
// through _getAccessToken() → auth.getSession() → initializePromise, that hang
// freezes every data-fetching screen. Override accessToken post-construction so
// _getAccessToken short-circuits to our synchronous sessionStore. Setting it
// here (rather than in the constructor settings) keeps supabase.auth.* working
// — the throwing Proxy is only installed when accessToken is in the settings
// object at construction time.
if (Platform.OS === 'web') {
  (supabase as any).accessToken = async () =>
    sessionStore.get()?.access_token ?? supabaseAnonKey;
}

// Returns a guaranteed-fresh access token for raw native uploads
// (FileSystem.uploadAsync), which attach the bearer manually and therefore
// bypass the JS client's automatic refresh. The cached sessionStore token can
// be stale if the app sat idle/backgrounded past the 1h token lifetime —
// storage-api then rejects the upload with HTTP 400 "jwt expired". On native,
// getSession() refreshes an expired token before returning; do NOT call this on
// web, where getSession() can hang on a stuck refresh (see accessToken override
// above). Web uploads go through supabase.storage, which refreshes on its own.
export async function getFreshAccessToken(): Promise<string> {
  return (await getFreshSession()).accessToken;
}

// Like getFreshAccessToken, but also returns the user id from the SAME session.
// Use this when building a storage path that must match `auth.uid()` (e.g. the
// avatars bucket's RLS check `auth.uid()::text = foldername[1]`). Deriving the
// path's user id from any other source (a cached profile row, etc.) risks a
// mismatch with the bearer token's subject → "new row violates row-level
// security policy". Native only, for the same reason as getFreshAccessToken.
export async function getFreshSession(): Promise<{ accessToken: string; userId: string; expiresInSec: number }> {
  let { data, error } = await supabase.auth.getSession();
  let session = data.session;

  // getSession() does NOT always refresh an expired token — it can hand back a
  // stale one. Storage then treats the expired JWT as anonymous (auth.uid()=null)
  // and RLS denies the insert as "new row violates row-level security policy"
  // (a 403, not a 400 jwt-expired). Force a refresh when at/near expiry.
  const now = Math.floor(Date.now() / 1000);
  if (session?.expires_at && session.expires_at <= now + 60) {
    const refreshed = await supabase.auth.refreshSession();
    if (refreshed.data.session) session = refreshed.data.session;
    if (refreshed.error) error = refreshed.error;
  }

  if (error || !session?.access_token) {
    throw new Error('Your session expired. Sign in again to continue.');
  }
  const expiresInSec = (session.expires_at ?? now) - now;
  return { accessToken: session.access_token, userId: session.user.id, expiresInSec };
}
