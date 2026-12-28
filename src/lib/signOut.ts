import { Platform } from 'react-native';
import { supabase } from './supabase';
import { sessionStore } from './sessionStore';
import { reportError } from './sentry';
import { clearPushToken } from '../hooks/usePushNotifications';

/**
 * Signs out this device only; the person's other devices stay signed in.
 * False when it didn't happen (no connection): they are still signed in, and
 * still get notifications.
 */
export async function signOutThisDevice(): Promise<boolean> {
  const userId = sessionStore.get()?.user.id;
  try {
    // Kept for clearing the push token below: by then the client has no session,
    // but a token stays valid until it expires. Web has no push token, and
    // getSession() can hang there.
    let accessToken: string | undefined;
    if (Platform.OS !== 'web') {
      const { data, error } = await supabase.auth.getSession();
      // Gone from the store: the session turned out to be revoked, so it's done.
      if (error) return !sessionStore.get();
      accessToken = data.session?.access_token;
    }

    // The upload queue needs nothing here: its items are saved already, and wait
    // for this account to sign back in.

    sessionStore.markIntentionalSignOut();
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) {
      // Or a later forced sign-out would pass for a tap on Sign out.
      sessionStore.consumeIntentionalSignOut();
      return false;
    }
    // Otherwise the next account on this phone gets this one's notifications.
    if (userId && accessToken) await clearPushToken(userId, accessToken);
    return true;
  } catch (err) {
    sessionStore.consumeIntentionalSignOut();
    reportError(err, { where: 'signOutThisDevice' });
    return false;
  }
}
