import React, { useEffect } from 'react';
import { View } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { initSentry, navigationIntegration, hasSentryDsn } from './src/lib/sentry';
import { DarkTheme, NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useAuth } from './src/hooks/useAuth';
import { usePushNotifications } from './src/hooks/usePushNotifications';
import { useRevenueCat } from './src/hooks/useRevenueCat';
import { useDeepLinks } from './src/hooks/useDeepLinks';
import { useShareIntent } from './src/hooks/useShareIntent';
import { useLiveActivities } from './src/hooks/useLiveActivities';
import { useWidgetSync } from './src/hooks/useWidgetSync';
import { navigationRef } from './src/lib/navigationRef';
import AuthNavigator from './src/navigation/AuthNavigator';
import AppNavigator from './src/navigation/AppNavigator';
import { ThemeProvider } from './src/context/ThemeContext';
import { TourProvider } from './src/context/TourContext';
import { ShareIntentProvider } from './src/lib/ShareIntentProvider';
import { LoadingBrandScreen } from './src/components/LoadingBrand';
import ConnectingScreen from './src/components/ConnectingScreen';
import ToastHost from './src/components/ToastHost';
import { LimitSheetHost } from './src/components/LimitSheet';
import { JoinCapsuleConfirmHost } from './src/components/JoinCapsuleConfirm';
import { PushPrimerHost } from './src/components/PushPrimer';
import OpeningAnimation from './src/components/brand/OpeningAnimation';
import { useOpeningHeld } from './src/components/brand/useOpeningHeld';
import { openingState } from './src/lib/openingState';

// Init Sentry once at module load. No-op when EXPO_PUBLIC_SENTRY_DSN is unset,
// and initialized-but-disabled in dev builds. All config lives in src/lib/sentry.
initSentry();

// Before the first render, so whatever mounts with the app is held behind the
// opening animation.
openingState.begin();

// The default theme's background is white, and shows whenever a screen doesn't
// cover the navigator for a frame.
const navigationTheme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: '#0A0A0A', card: '#0A0A0A' },
};

function RootNavigator() {
  const { session, loading, sessionKnown, slow, retry, showSignIn } = useAuth();
  usePushNotifications(session?.user.id);
  // Configure RevenueCat once and log the user in/out as the session changes,
  // so purchases tie to the Supabase user id (and the webhook can map them).
  // Mirrors usePushNotifications' lifecycle. No-op on web via the stub.
  useRevenueCat(session?.user.id);
  useDeepLinks(session);
  useShareIntent(session);
  // Keeps the lock-screen countdown in sync with capsules that are open for
  // photos. iOS-only; no-ops elsewhere and on iOS < 16.2.
  // undefined until the session is known, null when signed out.
  const surfaceUserId = sessionKnown ? session?.user.id ?? null : undefined;
  useLiveActivities(surfaceUserId);
  // Feeds the home screen and lock screen widgets.
  useWidgetSync(surfaceUserId);

  // Tells the opening animation the first real screen is decided. Signed in,
  // AppNavigator says when: it still has its initial route to pick.
  const signedIn = !!session;
  const connecting = loading && slow;
  useEffect(() => {
    if (connecting) openingState.setReady(true);
    else if (loading) openingState.setReady(false);
    else if (!signedIn) openingState.setReady(true);
  }, [connecting, loading, signedIn]);

  if (connecting) return <ConnectingScreen onRetry={retry} onSignIn={showSignIn} />;
  if (loading) return <LoadingBrandScreen />;

  if (!session) return <AuthNavigator />;
  return (
    <>
      <AppNavigator />
      <PushPrimerHost key={session.user.id} userId={session.user.id} />
    </>
  );
}

// No `linking` prop on NavigationContainer, deliberately. `useDeepLinks` owns
// every capsule:// URL via its own Linking listener + getInitialURL, and routes
// through navigationRef. Passing `prefixes` here made React Navigation a SECOND
// consumer of the same URLs — and with no `config` it auto-derives screen names
// from path segments, so `capsule://capsule/<id>/camera` became a navigate to a
// screen literally named "capsule":
//   The action 'NAVIGATE' with payload {"name":"capsule",...} was not handled
//   by any navigator. Do you have a screen named 'capsule'?
// Every shape hit this (join/<id>, reset-password/, capsule/<id>) — the Live
// Activity tap just surfaced it first. Adding a `config` instead would fix the
// parse but leave two things navigating for one tap.
/** The app, out of VoiceOver's reach while the opening animation covers it. */
function Underneath({ children }: { children: React.ReactNode }) {
  const held = useOpeningHeld();
  return (
    <View
      style={{ flex: 1 }}
      accessibilityElementsHidden={held}
      importantForAccessibility={held ? 'no-hide-descendants' : 'auto'}
    >
      {children}
    </View>
  );
}

function App() {
  const tree = (
    <ShareIntentProvider>
      <ThemeProvider>
        {/* Root SafeAreaProvider so overlays rendered as siblings of the navigator
            (e.g. ToastHost) can read insets — RN Navigation only provides one
            around the navigator's screens, not its sibling children. */}
        <SafeAreaProvider>
          <TourProvider>
            <NavigationContainer
              ref={navigationRef}
              theme={navigationTheme}
              onReady={() => navigationIntegration.registerNavigationContainer(navigationRef)}
            >
              <StatusBar style="light" />
              <RootNavigator />
              <ToastHost />
              <LimitSheetHost />
              <JoinCapsuleConfirmHost />
            </NavigationContainer>
          </TourProvider>
        </SafeAreaProvider>
      </ThemeProvider>
    </ShareIntentProvider>
  );

  // The overlay sits outside every provider: SafeAreaProvider draws nothing
  // until it has measured, and the first frame must already be coral.
  // Dark, so the launch coral on the native root view can't show behind the app.
  // The overlay is in this same commit, so no dark frame comes before it.
  return (
    <View style={{ flex: 1, backgroundColor: '#0A0A0A' }}>
      <Underneath>{tree}</Underneath>
      <OpeningAnimation />
    </View>
  );
}

// Wraps the root component so Sentry captures unhandled errors and
// React render exceptions. When DSN is unset, this is a passthrough.
export default hasSentryDsn ? Sentry.wrap(App) : App;
