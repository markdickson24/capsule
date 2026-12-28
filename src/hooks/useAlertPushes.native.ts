import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { cache } from '../lib/cache';

/** A push that arrives or is tapped means Alerts and its badge are stale. */
export function useAlertPushes() {
  useEffect(() => {
    const refetch = () => cache.invalidate('notifications');
    const subs = [
      Notifications.addNotificationReceivedListener(refetch),
      Notifications.addNotificationResponseReceivedListener(refetch),
    ];
    return () => subs.forEach(s => s.remove());
  }, []);
}
