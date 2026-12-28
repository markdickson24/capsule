import React from 'react';
import { Animated } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { proGateHit } from '../../../lib/proGate';
import { requestPushPermission } from '../../../hooks/usePushNotifications';
import { GENERAL_MOMENT, MOMENTS } from '../../../lib/onboardingMoments';
import OnboardingScreen from '../OnboardingScreen';

const mockRpc = jest.fn();
const mockUpdate = jest.fn();
let mockDisplayName: string | null = null;
let mockSaveError: { message: string } | null = null;
jest.mock('../../../lib/supabase', () => {
  const builder = () => {
    let writing = false;
    const chain: any = {
      then: (resolve: (v: any) => void) =>
        resolve({ data: !writing && mockDisplayName ? { display_name: mockDisplayName } : null, error: writing ? mockSaveError : null }),
      update: (payload: unknown) => { writing = true; mockUpdate(payload); return chain; },
    };
    for (const m of ['select', 'eq', 'single', 'maybeSingle']) chain[m] = () => chain;
    return chain;
  };
  return {
    supabase: {
      from: builder,
      rpc: (...args: unknown[]) => mockRpc(...args),
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    },
    getFreshSession: jest.fn(),
  };
});
jest.mock('../../../hooks/usePushNotifications', () => ({ requestPushPermission: jest.fn(() => Promise.resolve(true)) }));
jest.mock('../../../lib/proGate', () => ({ proGateHit: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(), MediaTypeOptions: { Images: 'Images' } }));

const navigation = { replace: jest.fn(), navigate: jest.fn() };
const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
const created = () => mockRpc.mock.calls.filter(c => c[0] === 'create_capsule_with_owner');

async function toMoments() {
  await render(<OnboardingScreen navigation={navigation as any} route={{} as any} />, { wrapper: AllProviders });
  await fireEvent.changeText(screen.getByLabelText('Display name'), 'Jordan Lee');
  await press('Next');
  await screen.findByText('What are you waiting for?');
}

const args = (title: string, occasion: string, unlockAt: Date) => ({
  p_title: title,
  p_description: null,
  p_unlock_at: unlockAt.toISOString(),
  p_contribution_lock_at: null,
  p_unlock_mode: 'time',
  p_superlative_voting_hours: 48,
  p_owner_preview_locked: true,
  p_occasion: occasion,
  p_visibility: 'invite',
});

beforeEach(async () => {
  await AsyncStorage.clear();
  sessionStore.set({ user: { id: 'user-1' } } as any);
  mockSaveError = null;
  mockDisplayName = null;
  mockRpc.mockReset().mockResolvedValue({ data: 'cap-1', error: null });
  mockUpdate.mockClear();
  (proGateHit as jest.Mock).mockClear();
  (requestPushPermission as jest.Mock).mockClear();
  navigation.replace.mockClear();
});

test('an empty name is blocked, and nothing is saved', async () => {
  await render(<OnboardingScreen navigation={navigation as any} route={{} as any} />, { wrapper: AllProviders });
  await press('Next');
  expect(screen.getByText('Enter a display name.')).toBeTruthy();
  expect(screen.queryByText('What are you waiting for?')).toBeNull();
  expect(mockUpdate).not.toHaveBeenCalled();
});

test.each([
  ['jsmith1987', ''], // the server's fallback: the email's local part
  ['Jordan Lee', 'Jordan Lee'], // a name Apple gave
])('a saved name of %s opens the field as "%s"', async (saved, shown) => {
  mockDisplayName = saved;
  sessionStore.set({ user: { id: 'user-1', email: 'jsmith1987@example.com' } } as any);
  await render(<OnboardingScreen navigation={navigation as any} route={{} as any} />, { wrapper: AllProviders });
  await act(async () => {});
  expect(screen.getByLabelText('Display name').props.value).toBe(shown);
});

test('the default wedding capsule is created once, however often Create is tapped', async () => {
  await toMoments();
  expect(screen.getByText('Nice to meet you, Jordan.')).toBeTruthy();
  expect(mockUpdate).not.toHaveBeenCalled();

  await press('Create my capsule');
  // Still on screen while the step fades out.
  const again = screen.queryByLabelText('Create my capsule');
  if (again) await fireEvent.press(again);
  await screen.findByText('Maybe later');

  expect(created()).toEqual([['create_capsule_with_owner', args('The Wedding Capsule', 'wedding', MOMENTS[0].dateChips[0].resolve())]]);
  expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ display_name: 'Jordan Lee' }));
});

test('typed words name the capsule and make it a general one', async () => {
  await toMoments();
  await press('Rename The Wedding Capsule');
  await fireEvent.changeText(screen.getByLabelText('Capsule name'), 'Lake week');
  await press('Create my capsule');
  await screen.findByText('Maybe later');
  expect(created()[0][1]).toEqual(args('Lake week', 'general', GENERAL_MOMENT.dateChips[0].resolve()));
});

test('a tapped moment stays put when its name is typed', async () => {
  await toMoments();
  await press('A trip');
  await press(`Rename ${MOMENTS[1].titleSeed}`);
  await fireEvent.changeText(screen.getByLabelText('Capsule name'), 'Lake week');
  await press('Create my capsule');
  await screen.findByText('Maybe later');
  expect(created()[0][1]).toEqual(args('Lake week', 'vacation', MOMENTS[1].dateChips[0].resolve()));
});

test('Skip saves, asks about pushes, then goes Home', async () => {
  await toMoments();
  await press('Skip for now');
  await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('Tabs', { screen: 'Home' }));
  expect(mockUpdate).toHaveBeenCalledTimes(1);
  expect(requestPushPermission).toHaveBeenCalledWith('user-1');
  expect(created()).toHaveLength(0);
});

test('a failed save shows why and stays', async () => {
  mockSaveError = { message: 'nope' };
  await toMoments();
  await press('Create my capsule');
  expect(await screen.findByText("Couldn't save your profile. Try again.")).toBeTruthy();
  expect(created()).toHaveLength(0);
  expect(screen.getByText('What are you waiting for?')).toBeTruthy();
});

test('the capsule limit opens the paywall sheet, and Create works again', async () => {
  mockRpc.mockResolvedValue({ data: null, error: { message: 'CAPSULE_LIMIT_REACHED' } });
  await toMoments();
  await press('Create my capsule');
  await waitFor(() => expect(proGateHit).toHaveBeenCalled());
  await press('Create my capsule');
  await waitFor(() => expect(created()).toHaveLength(2));
});

test('Maybe later remembers to ask again, and Sealed nudges and links Discord', async () => {
  await toMoments();
  await press('Create my capsule');
  await fireEvent.press(await screen.findByText('Maybe later'));
  expect(await screen.findByText(MOMENTS[0].nudge)).toBeTruthy();
  expect(screen.getByLabelText('Join the Capsule Discord community')).toBeTruthy();
  expect(await AsyncStorage.getItem('cap_notif_reprime:user-1')).toBe('1');
  expect(requestPushPermission).not.toHaveBeenCalled();
});

// Held animations, so the second move is certainly asked for mid-transition.
test('a move asked for mid-transition still happens', async () => {
  const pending: (() => void)[] = [];
  const spy = jest.spyOn(Animated, 'parallel').mockImplementation(() => ({
    start: (done?: Animated.EndCallback) => { pending.push(() => done?.({ finished: true })); },
    stop() {},
    reset() {},
  }));
  const finishOne = () => act(async () => { pending.shift()?.(); });

  await render(<OnboardingScreen navigation={navigation as any} route={{} as any} />, { wrapper: AllProviders });
  await fireEvent.changeText(screen.getByLabelText('Display name'), 'Jordan Lee');
  await press('Next');
  await finishOne(); // faded out: step 2 is on screen, still arriving
  await press('Back');
  while (pending.length) await finishOne();

  expect(screen.getByLabelText('Display name')).toBeTruthy();
  spy.mockRestore();
});
