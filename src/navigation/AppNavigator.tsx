import React, { useCallback, useEffect, useState } from 'react';
import { Animated, View, Text, StyleSheet, Platform } from 'react-native';
import { createBottomTabNavigator, BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { useFocusEffect } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HomeIcon, PlusCircleIcon } from '../components/OutlineIcons';
import { Camera } from '../components/capsule/CapsuleIcons';
import { Bell } from '../components/PeopleIcons';
import { Person } from '../components/entry/EntryIcons';
import { AppTabParamList, AppStackParamList } from '../types/navigation';
import LoadingBrand, { LoadingBrandScreen } from '../components/LoadingBrand';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { cache } from '../lib/cache';
import { haptics } from '../lib/haptics';
import { useTheme } from '../context/ThemeContext';
import { useTour, measureNode } from '../context/TourContext';
import AccentSurface from '../components/AccentSurface';
import PressableScale from '../components/PressableScale';
import { backdropRef, backdropStyle, CapsuleMorphHost } from '../components/CapsuleMorph';
import { springTo } from '../lib/motion';
import { openingState } from '../lib/openingState';
import TabScene, { TabTrail } from './TabScene';
import HomeScreen from '../screens/app/HomeScreen';
import CreateScreen from '../screens/app/CreateScreen';
import CameraScreen from '../screens/app/CameraScreen';
import NotificationsScreen from '../screens/app/NotificationsScreen';
import ProfileScreen from '../screens/app/ProfileScreen';
import CapsuleDetailScreen from '../screens/app/CapsuleDetailScreen';
import PublicProfileScreen from '../screens/app/PublicProfileScreen';
import PreviewScreen from '../screens/app/PreviewScreen';
import ResetPasswordScreen from '../screens/app/ResetPasswordScreen';
import EditCapsuleScreen from '../screens/app/EditCapsuleScreen';
import ManageMembersScreen from '../screens/app/ManageMembersScreen';
import SettingsScreen from '../screens/app/SettingsScreen';
import EditProfileScreen from '../screens/app/EditProfileScreen';
import BlockedUsersScreen from '../screens/app/BlockedUsersScreen';
import OnboardingScreen from '../screens/app/OnboardingScreen';
import FriendsScreen from '../screens/app/FriendsScreen';
import QRScannerScreen from '../screens/app/QRScannerScreen';
import GroupDetailScreen from '../screens/app/GroupDetailScreen';
import ManageGroupScreen from '../screens/app/ManageGroupScreen';
import CreateGroupScreen from '../screens/app/CreateGroupScreen';

const Tab = createBottomTabNavigator<AppTabParamList>();
const Stack = createNativeStackNavigator<AppStackParamList>();

type TabConfig = { Icon: typeof Camera; label: string };
const TAB_CONFIG: Record<string, TabConfig> = {
  Home:          { Icon: HomeIcon,       label: 'Home' },
  Create:        { Icon: PlusCircleIcon, label: 'Create' },
  Camera:        { Icon: Camera,         label: '' },
  Notifications: { Icon: Bell,           label: 'Alerts' },
  Profile:       { Icon: Person,         label: 'Profile' },
};

/** Bounces a tab's icon when that tab is selected. */
function TabPop({ focused, children }: { focused: boolean; children: React.ReactNode }) {
  const scale = React.useRef(new Animated.Value(1)).current;
  const mounted = React.useRef(false);
  useEffect(() => {
    if (mounted.current && focused) { scale.setValue(0.7); springTo(scale, 1, 'bounce'); }
    mounted.current = true;
  }, [focused]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}

/** Always takes its space, so selecting a tab doesn't shove the icon up. */
function TabUnderline({ focused, color }: { focused: boolean; color: string }) {
  const scaleX = React.useRef(new Animated.Value(focused ? 1 : 0)).current;
  useEffect(() => { springTo(scaleX, focused ? 1 : 0, focused ? 'enter' : 'press'); }, [focused]);
  return <Animated.View style={[styles.underline, { backgroundColor: color, transform: [{ scaleX }] }]} />;
}

function CustomTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { accentColor, onAccentColor } = useTheme();
  const [unreadCount, setUnreadCount] = useState(0);
  const { registerTarget, unregisterTarget } = useTour();
  const makeTabRef = React.useCallback((routeName: string) => (node: any) => {
    const id = `tab:${routeName}`;
    if (node) registerTarget(id, () => measureNode(node));
    else unregisterTarget(id);
  }, [registerTarget, unregisterTarget]);

  // Badge is derived from the `notifications` cache the Alerts screen already
  // fills, instead of an independent per-tab-switch query throttled to 60s (which
  // left the badge stale for up to a minute after reading — BUGS.md #10). When the
  // cache is populated the count is the length of that grouped list; when it's been
  // invalidated (or never loaded — e.g. cold start before visiting Alerts) we fall
  // back to a lightweight count query. Subscribing means the badge updates the
  // instant a notification is read/dismissed/received.
  useEffect(() => {
    let active = true;
    async function fetchCount() {
      const session = sessionStore.get();
      if (!session) return;
      const { count, error } = await supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', session.user.id)
        .is('read_at', null);
      // Offline says nothing about what is unread.
      if (active && !error) setUnreadCount(count ?? 0);
    }
    function recompute() {
      const cached = cache.get<{ notifications: unknown[] }>('notifications');
      if (cached?.notifications) setUnreadCount(cached.notifications.length);
      else fetchCount();
    }
    recompute();
    const unsubscribe = cache.subscribe('notifications', recompute);
    return () => { active = false; unsubscribe(); };
  }, []);

  // The camera is full screen; its close button is the way back.
  if (state.routes[state.index].name === 'Camera') return null;

  return (
    <View style={[styles.wrapper, { paddingBottom: insets.bottom }]}>
      <View style={styles.bar}>
        {state.routes.map((route, index) => {
          const isFocused = state.index === index;
          const config = TAB_CONFIG[route.name];
          const isCamera = route.name === 'Camera';

          const onPress = () => {
            if (isCamera) haptics.medium();
            else haptics.light();
            // Create is a full screen over the tabs, not a tab.
            if (route.name === 'Create') navigation.navigate('CreateCapsule' as never);
            else if (!isFocused) navigation.navigate(route.name);
          };

          if (isCamera) {
            return (
              <View key={route.key} style={styles.cameraSlot}>
                <View style={styles.cameraRing}>
                  <PressableScale
                    scaleTo={0.86}
                    haptic={false}
                    ref={makeTabRef(route.name)}
                    {...({ collapsable: false } as any)}
                    style={[styles.cameraBtn, isFocused && styles.cameraBtnActive, Platform.select({
                      default: { shadowColor: accentColor, shadowOpacity: isFocused ? 0.75 : 0.5, shadowRadius: isFocused ? 16 : 12, shadowOffset: { width: 0, height: 4 } },
                      web: {},
                    })]}
                    onPress={onPress}
                    accessibilityRole="button"
                    accessibilityLabel="Open camera"
                    accessibilityState={{ selected: isFocused }}
                  >
                    <AccentSurface style={styles.cameraBtnFill}>
                      <Camera size={26} color={onAccentColor} />
                    </AccentSurface>
                  </PressableScale>
                </View>
              </View>
            );
          }

          const showBadge = route.name === 'Notifications' && unreadCount > 0;

          return (
            <PressableScale
              scaleTo={0.88}
              haptic={false}
              key={route.key}
              ref={makeTabRef(route.name)}
              {...({ collapsable: false } as any)}
              style={styles.tab}
              onPress={onPress}
              // Create opens a full screen, so it's a button rather than a tab.
              accessibilityRole={route.name === 'Create' ? 'button' : 'tab'}
              accessibilityState={route.name === 'Create' ? undefined : { selected: isFocused }}
              accessibilityLabel={showBadge ? `${config.label}, ${unreadCount} new` : config.label}
            >
              <TabPop focused={isFocused}>
                <config.Icon
                  size={22}
                  color={isFocused ? accentColor : '#888888'}
                  strokeWidth={isFocused ? 2.4 : 1.8}
                />
                {showBadge && (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText} maxFontSizeMultiplier={1.3}>
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </Text>
                  </View>
                )}
              </TabPop>
              <Text style={[styles.label, isFocused && { color: accentColor }]} maxFontSizeMultiplier={1.3} numberOfLines={1}>
                {config.label}
              </Text>
              <TabUnderline focused={isFocused} color={accentColor} />
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: '#111111',
    borderTopWidth: 1,
    borderTopColor: '#1E1E1E',
  },
  bar: {
    flexDirection: 'row',
    height: 60,
    alignItems: 'flex-end',
    paddingBottom: 8,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 3,
  },
  label: {
    fontSize: 11,
    color: '#888888',
    fontWeight: '500',
  },
  labelActive: {
    color: '#FF6B35',
  },
  underline: {
    width: 18,
    height: 2,
    backgroundColor: '#FF6B35',
    borderRadius: 1,
  },
  cameraSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 4,
  },
  cameraRing: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: '#0A0A0A', // screen background — carves a notch in the bar
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ translateY: -10 }],
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -6,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#FF3B30',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  cameraBtn: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FF6B35',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    overflow: 'hidden',
  },
  cameraBtnFill: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  cameraBtnActive: {},
});

/** The Create tab is only a button. Should anything select it, open the flow instead. */
function CreateTab({ navigation }: BottomTabScreenProps<AppTabParamList, 'Create'>) {
  useFocusEffect(useCallback(() => {
    navigation.navigate('Home');
    navigation.getParent()?.navigate('CreateCapsule');
  }, [navigation]));
  return <View style={{ flex: 1, backgroundColor: '#0A0A0A' }} />;
}

function TabNavigator() {
  const trail = React.useRef<TabTrail>({ current: 0, previous: 0 }).current;
  return (
    // Steps back while a capsule opens over it.
    <Animated.View ref={backdropRef} collapsable={false} style={backdropStyle}>
    <Tab.Navigator
      tabBar={props => <CustomTabBar {...props} />}
      // So the camera's close button returns to the tab you came from.
      backBehavior="history"
      screenOptions={{ headerShown: false }}
      screenLayout={({ route, navigation, children }) => {
        // Camera opens instantly: a moving preview costs shots.
        if (route.name === 'Camera') return children;
        const { routes, index } = navigation.getState();
        const own = routes.findIndex(r => r.key === route.key);
        return (
          <TabScene focused={own === index} index={own} trail={trail}>
            {children}
          </TabScene>
        );
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Create" component={CreateTab} />
      <Tab.Screen name="Camera" component={CameraScreen} />
      <Tab.Screen name="Notifications" component={NotificationsScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
    </Animated.View>
  );
}

export default function AppNavigator() {
  const { accentColor } = useTheme();
  const [initialRoute, setInitialRoute] = useState<'Onboarding' | 'Tabs' | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const session = sessionStore.get();
    if (!session) { setInitialRoute('Tabs'); return; }

    const userId = session.user.id;

    sessionStore.wasOnboarded(userId).then(flag => {
      if (cancelled) return;

      if (flag) {
        // Fast path: a previous launch already confirmed this user is
        // onboarded — skip the network round-trip entirely instead of
        // blocking first paint on it. onboarded_at never un-sets in practice.
        setInitialRoute('Tabs');
        return;
      }

      // Slow path (first launch, fresh install, or not yet onboarded): fall
      // back to the original network check.
      let resolved = false;
      timeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          setInitialRoute('Tabs');
        }
      }, 5000);

      Promise.resolve(
        supabase
          .from('users')
          .select('onboarded_at')
          .eq('id', userId)
          .single()
      )
        .then(({ data, error }) => {
          if (resolved || cancelled) return;
          resolved = true;
          if (timeout) clearTimeout(timeout);
          if (error) {
            setInitialRoute('Tabs');
            return;
          }
          const onboarded = !!(data as any)?.onboarded_at;
          if (onboarded) sessionStore.markOnboarded(userId);
          setInitialRoute(onboarded ? 'Tabs' : 'Onboarding');
        })
        .catch(() => {
          if (resolved || cancelled) return;
          resolved = true;
          if (timeout) clearTimeout(timeout);
          setInitialRoute('Tabs');
        });
    });

    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
    };
  }, []);

  useEffect(() => {
    openingState.setReady(initialRoute !== null);
  }, [initialRoute]);

  if (initialRoute === null) return <LoadingBrandScreen />;

  return (
    <>
    <Stack.Navigator initialRouteName={initialRoute} screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Onboarding" component={OnboardingScreen} options={{ gestureEnabled: false, animation: 'fade' }} />
      <Stack.Screen name="Tabs" component={TabNavigator} options={{ animation: 'fade' }} />
      <Stack.Screen
        name="CapsuleDetail"
        component={CapsuleDetailScreen}
        // A push for another capsule must not take over the one on screen.
        getId={({ params }) => params?.capsuleId}
        // CapsuleMorph moves instead. The screen goes back to 'default' once it's open.
        options={({ route }) => (route.params?.fromCard ? { animation: 'none' } : {})}
      />
      <Stack.Screen name="PublicProfile" component={PublicProfileScreen} />
      <Stack.Screen
        name="Preview"
        component={PreviewScreen}
        options={{ animation: 'none' }}
      />
      <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
      <Stack.Screen name="EditCapsule" component={EditCapsuleScreen} />
      <Stack.Screen name="ManageMembers" component={ManageMembersScreen} />
      <Stack.Screen name="Settings" component={SettingsScreen} />
      <Stack.Screen name="EditProfile" component={EditProfileScreen} />
      <Stack.Screen name="BlockedUsers" component={BlockedUsersScreen} />
      <Stack.Screen name="Friends" component={FriendsScreen} />
      <Stack.Screen name="QRScanner" component={QRScannerScreen} options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="GroupDetail" component={GroupDetailScreen} getId={({ params }) => params?.groupId} />
      <Stack.Screen name="ManageGroup" component={ManageGroupScreen} options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="CreateGroup" component={CreateGroupScreen} options={{ animation: 'slide_from_bottom' }} />
      {/* A card, not a modal: CapsuleMorph has to be able to draw over it. */}
      <Stack.Screen name="CreateCapsule" component={CreateScreen} options={{ animation: 'slide_from_bottom', gestureEnabled: false }} />
    </Stack.Navigator>
    <CapsuleMorphHost />
    </>
  );
}
