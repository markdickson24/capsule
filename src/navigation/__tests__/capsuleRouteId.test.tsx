import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '../../context/ThemeContext';
import { TourProvider } from '../../context/TourContext';
import AppNavigator from '../AppNavigator';

// The real navigator and its real config; every screen is a stub.
jest.mock('../../screens/app/HomeScreen', () => () => null);
jest.mock('../../screens/app/CreateScreen', () => () => null);
jest.mock('../../screens/app/CameraScreen', () => () => null);
jest.mock('../../screens/app/NotificationsScreen', () => () => null);
jest.mock('../../screens/app/ProfileScreen', () => () => null);
jest.mock('../../screens/app/PublicProfileScreen', () => () => null);
jest.mock('../../screens/app/PreviewScreen', () => () => null);
jest.mock('../../screens/app/ResetPasswordScreen', () => () => null);
jest.mock('../../screens/app/EditCapsuleScreen', () => () => null);
jest.mock('../../screens/app/ManageMembersScreen', () => () => null);
jest.mock('../../screens/app/SettingsScreen', () => () => null);
jest.mock('../../screens/app/EditProfileScreen', () => () => null);
jest.mock('../../screens/app/BlockedUsersScreen', () => () => null);
jest.mock('../../screens/app/OnboardingScreen', () => () => null);
jest.mock('../../screens/app/FriendsScreen', () => () => null);
jest.mock('../../screens/app/QRScannerScreen', () => () => null);
jest.mock('../../screens/app/ManageGroupScreen', () => () => null);
jest.mock('../../screens/app/CreateGroupScreen', () => () => null);
jest.mock('../../screens/app/CapsuleDetailScreen', () => {
  const { Text } = require('react-native');
  return ({ route }: any) => <Text>capsule {route.params.capsuleId}</Text>;
});
jest.mock('../../screens/app/GroupDetailScreen', () => {
  const { Text } = require('react-native');
  return ({ route }: any) => <Text>group {route.params.groupId}</Text>;
});
jest.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => {
      const chain: any = { then: (resolve: (v: any) => void) => resolve({ data: null, count: 0, error: null }) };
      for (const m of ['select', 'eq', 'is', 'single']) chain[m] = () => chain;
      return chain;
    },
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  },
}));

test.each([
  ['CapsuleDetail', 'capsuleId', 'capsule'],
  ['GroupDetail', 'groupId', 'group'],
])('%s: another id gets its own screen, the same id does not', async (name, key, word) => {
  const ref = createNavigationContainerRef<any>();
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
      <ThemeProvider>
        <NavigationContainer ref={ref}>
          <TourProvider><AppNavigator /></TourProvider>
        </NavigationContainer>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  const open = (id: string) => act(async () => { ref.navigate(name, { [key]: id }); });
  const stack = () => ref.getRootState().routes.map((r: any) => r.params?.[key] ?? r.name);

  await open('a');
  const first = ref.getRootState().routes[1].key;
  // A push for b tapped while a is on screen.
  await open('b');
  expect(stack()).toEqual(['Tabs', 'a', 'b']);
  expect(screen.getByText(`${word} b`)).toBeTruthy();

  await act(async () => { ref.goBack(); });
  expect(stack()).toEqual(['Tabs', 'a']);
  await open('a');
  expect(stack()).toEqual(['Tabs', 'a']);
  expect(ref.getRootState().routes[1].key).toBe(first);
});
