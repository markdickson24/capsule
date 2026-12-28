import React from 'react';
import { AppState } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AllProviders } from '../../../test/renderWithProviders';
import { PushPrimerHost } from '../PushPrimer';
import { canAskForPush, requestPushPermission } from '../../hooks/usePushNotifications';

let mockRoute = 'Home';
jest.mock('../../lib/navigationRef', () => ({ navigationRef: { isReady: () => true, navigate: jest.fn(), getCurrentRoute: () => ({ name: mockRoute }) } }));
jest.mock('../../lib/supabase', () => ({ supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } } }));
jest.mock('../../hooks/usePushNotifications', () => ({
  canAskForPush: jest.fn(async () => true),
  requestPushPermission: jest.fn(async () => true),
}));

const title = () => screen.queryByText('Know when it opens');
const wait = async (n = 4) => { for (let i = 0; i < n; i++) await act(async () => { jest.advanceTimersByTime(1500); }); };
const launch = () => render(<PushPrimerHost userId="me" />, { wrapper: AllProviders });

beforeEach(async () => {
  await AsyncStorage.clear();
  AppState.currentState = 'active';
  mockRoute = 'Home';
  (canAskForPush as jest.Mock).mockResolvedValue(true);
  (requestPushPermission as jest.Mock).mockClear();
  jest.useFakeTimers();
});
afterEach(() => { jest.useRealTimers(); });

it('asks a returning person on Home, once', async () => {
  const first = await launch();
  await wait();
  await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Yes, notify me' })); });
  expect(requestPushPermission).toHaveBeenCalledWith('me');
  await first.unmount();
  await launch();
  await wait();
  expect(title()).toBeNull();
});

it('never spends the system prompt on "Not now"', async () => {
  await launch();
  await wait();
  await act(async () => { fireEvent.press(screen.getByText('Not now')); });
  expect(requestPushPermission).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem('cap_push_primer:me')).toBe('1');
});

it('stays away once iOS has an answer, and from Onboarding, which asks itself', async () => {
  (canAskForPush as jest.Mock).mockResolvedValue(false);
  const decided = await launch();
  await wait();
  expect(title()).toBeNull();
  await decided.unmount();

  (canAskForPush as jest.Mock).mockResolvedValue(true);
  mockRoute = 'Onboarding';
  await launch();
  await wait(2);
  mockRoute = 'Home';
  await wait();
  expect(title()).toBeNull();
});

it('waits for Home', async () => {
  mockRoute = 'CapsuleDetail';
  await launch();
  await wait();
  expect(title()).toBeNull();
  mockRoute = 'Home';
  await wait();
  expect(title()).toBeTruthy();
});
