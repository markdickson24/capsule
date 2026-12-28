import { useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { supabase } from '../lib/supabase';
import { navigationRef } from '../lib/navigationRef';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

type TapData = Record<string, string> | undefined;

const TAP_WAIT_MS = 90_000;
let waitingTap: ReturnType<typeof setInterval> | undefined;

function cancelWaitingTap() {
  clearInterval(waitingTap);
  waitingTap = undefined;
}

function tapTarget(data: TapData): [string, object] | null {
  if (data?.capsuleId) return ['CapsuleDetail', { capsuleId: data.capsuleId }];
  if (data?.groupId) return ['GroupDetail', { groupId: data.groupId }];
  if (data?.screen === 'Notifications') return ['Tabs', { screen: 'Notifications' }];
  return null;
}

// The session may still be restoring when a tap arrives, and isReady() is also
// true for a navigator without the target route, where navigate() is dropped. So
// wait for the route itself. A newer tap replaces a waiting one.
function openFromTap(data: TapData) {
  const target = tapTarget(data);
  if (!target) return;
  cancelWaitingTap();
  const [name, params] = target;
  const open = () => {
    if (!navigationRef.isReady()) return false;
    if (!(navigationRef.getRootState()?.routeNames as string[] | undefined)?.includes(name)) return false;
    (navigationRef.navigate as (name: string, params: object) => void)(name, params);
    return true;
  };
  if (open()) return;
  const deadline = Date.now() + TAP_WAIT_MS;
  waitingTap = setInterval(() => {
    if (open()) cancelWaitingTap();
    else if (Date.now() >= deadline) {
      cancelWaitingTap();
      console.warn('[PushNotifications] gave up waiting to open a tapped notification');
    }
  }, 150);
}

export function usePushNotifications(userId?: string) {
  useEffect(() => {
    if (!userId) return;
    registerToken(userId);
  }, [userId]);

  // A waiting tap belongs to whoever was signed in. undefined -> user is the
  // session being restored, so it survives that.
  const tapOwner = useRef(userId);
  useEffect(() => {
    if (tapOwner.current && tapOwner.current !== userId) cancelWaitingTap();
    tapOwner.current = userId;
  }, [userId]);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    const sub = Notifications.addNotificationResponseReceivedListener(response => {
      openFromTap(response.notification.request.content.data as TapData);
    });

    Notifications.getLastNotificationResponseAsync().then(response => {
      if (response) openFromTap(response.notification.request.content.data as TapData);
    });

    return () => {
      sub.remove();
      cancelWaitingTap();
    };
  }, []);
}

// Launch-path registration: NEVER requests permission. iOS gives exactly one
// shot at the native prompt, and firing it cold at launch (it used to stack on
// top of Onboarding step 1 for fresh sign-ups) burns it at the worst possible
// moment. This only refreshes the token for users who already granted; the
// actual ask happens via requestPushPermission() below, behind Onboarding v2's
// contextual primer.
async function registerToken(userId: string) {
  if (Platform.OS === 'web') return;

  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') return;

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId;

  let token: string | undefined;
  try {
    const result = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    token = result.data;
  } catch (e) {
    console.warn('[PushNotifications] getExpoPushTokenAsync failed:', e);
    return;
  }

  if (!token) return;

  await supabase
    .from('users')
    .update({ push_token: token })
    .eq('id', userId);
}

/**
 * Clears this user's push token. Only signOutThisDevice calls it, right AFTER a
 * successful sign-out (a failed one must leave the account its notifications),
 * so it carries the session's last access token: the client has none by then,
 * and RLS would match no rows. Without this, a shared phone keeps showing the
 * departing account's pushes to the next one, which registers the same token
 * with no new prompt. Best-effort.
 *
 * Not for account deletion: the row is gone with the account.
 */
export async function clearPushToken(userId: string, accessToken: string): Promise<void> {
  try {
    await supabase
      .from('users')
      .update({ push_token: null })
      .eq('id', userId)
      .setHeader('Authorization', `Bearer ${accessToken}`);
  } catch (e) {
    console.warn('[PushNotifications] clearPushToken failed:', e);
  }
}

/** True while the system prompt is still unspent. */
export async function canAskForPush(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  return (await Notifications.getPermissionsAsync()).status === 'undetermined';
}

/**
 * The one place the native permission prompt is allowed to fire. Called from
 * the Onboarding "Don't miss it" primer and PushPrimer on Home.
 * Returns whether pushes ended up enabled; registers the token on grant.
 */
export async function requestPushPermission(userId: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') return false;

  await registerToken(userId);
  return true;
}
