import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { configurePurchases, identifyUser, resetUser } from '../lib/purchases';

/**
 * App-level RevenueCat lifecycle: configure the SDK once at launch, then keep
 * the RevenueCat app-user id in sync with the signed-in Supabase user. Mirrors
 * usePushNotifications(session?.user.id) — call once from RootNavigator.
 *
 * - configure on mount (idempotent)
 * - logIn when a user id appears / changes, and again on foreground (a no-op
 *   once it has succeeded)
 * - logOut when the user signs out
 */
export function useRevenueCat(userId?: string) {
  const signedInRef = useRef<string | null>(null);

  useEffect(() => {
    configurePurchases();
  }, []);

  useEffect(() => {
    if (!userId) {
      // Even if logIn failed here: a tap on Upgrade may have recovered it since.
      if (signedInRef.current) {
        signedInRef.current = null;
        resetUser();
      }
      return;
    }
    signedInRef.current = userId;
    identifyUser(userId);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') identifyUser(userId);
    });
    return () => sub.remove();
  }, [userId]);
}
