import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { limitSheet } from '../../../lib/limitSheet';
import { submitCapsule } from '../../../lib/submitCapsule';
import CreateScreen from '../CreateScreen';

// The flow's wiring: one capsule per lock, no guessing at the tier, a kept
// capsule always reaches Sealed, and nothing typed is dropped without asking.

jest.mock('../../../lib/submitCapsule', () => ({ submitCapsule: jest.fn() }));

let mockEntitlements = { isPro: false, loading: false };
jest.mock('../../../hooks/useEntitlements', () => ({ useEntitlements: () => mockEntitlements }));

const mockFriends = Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, display_name: `Friend ${i}`, avatar_url: null }));
jest.mock('../../../lib/friends', () => ({ listFriends: () => Promise.resolve(mockFriends) }));

jest.mock('../../../lib/groups', () => ({
  getGroup: () => Promise.resolve({ id: 'g1', name: 'Climbers' }),
  getGroupMembers: () => Promise.resolve([{ user_id: 'user-1' }]),
  unlockDurationLabel: () => '',
}));

jest.mock('../../../lib/supabase', () => {
  const mockChain: any = { then: (resolve: (v: any) => void) => resolve({ data: null, error: null }) };
  for (const m of ['select', 'eq', 'not', 'maybeSingle', 'single']) mockChain[m] = () => mockChain;
  return {
    supabase: {
      from: () => mockChain,
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    },
  };
});

const mockNavigation = {
  goBack: jest.fn(), replace: jest.fn(), popTo: jest.fn(), navigate: jest.fn(), isFocused: () => true,
};
let mockParams: object | undefined;
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: mockParams }),
}));

const submit = submitCapsule as jest.Mock;
const SEALED = { ok: true, capsuleId: 'cap-1', invited: [], coverKey: null };

/** Past the guard that swallows a second tap right after a step appears. */
const settle = () => act(() => new Promise<void>(r => setTimeout(r, 400)));
const press = async (label: string) => { await fireEvent.press(screen.getByLabelText(label)); await settle(); };

async function open() {
  await render(<CreateScreen />, { wrapper: AllProviders });
  await settle();
}
async function toDetails(name = 'Sam and Jo') {
  await press('Continue with Wedding');
  await fireEvent.changeText(screen.getByLabelText('Capsule name'), name);
}

beforeEach(() => {
  cache.clear();
  sessionStore.set({ user: { id: 'user-1' } } as any);
  mockEntitlements = { isPro: false, loading: false };
  mockParams = undefined;
  submit.mockReset().mockResolvedValue(SEALED);
  Object.values(mockNavigation).forEach(f => jest.isMockFunction(f) && f.mockClear());
});

test('a double tap on Lock submits once', async () => {
  submit.mockReturnValue(new Promise(() => {}));
  await open();
  await toDetails();
  await press('Next: invite people');

  // Both before React can re-render the button as busy.
  const lock = screen.getByLabelText('Lock capsule');
  await act(async () => { fireEvent.press(lock); fireEvent.press(lock); });
  expect(submit).toHaveBeenCalledTimes(1);

  // And nothing closes or goes back while saving.
  await press('Back');
  expect(screen.getByText('Who’s in?')).toBeTruthy();
});

test('while entitlements load there is no "on Free" and no paywall', async () => {
  mockEntitlements = { isPro: false, loading: true };
  const paywall = jest.spyOn(limitSheet, 'show');
  await open();
  await toDetails();
  await press('Next: invite people');
  // One more than a free capsule holds.
  for (const f of mockFriends) await fireEvent.press(screen.getByLabelText(f.display_name));
  expect(screen.queryByText(/on Free/)).toBeNull();
  await press('Lock & invite 10');
  expect(paywall).not.toHaveBeenCalled();
  expect(submit.mock.calls[0][0].invitees).toHaveLength(10);
  paywall.mockRestore();
});

test('a kept capsule whose invite and cover failed still reaches Sealed', async () => {
  await open();
  await toDetails();
  await press('Next: invite people');
  await fireEvent.press(screen.getByLabelText('Friend 0'));
  await press('Lock & invite 1');

  expect(await screen.findByText('Sealed')).toBeTruthy();
  // Only the invites that went through.
  expect(screen.queryByText(/invite sent/)).toBeNull();
  expect(screen.getByText('Just you so far')).toBeTruthy();

  await press('Done');
  expect(mockNavigation.replace).toHaveBeenCalledWith('CapsuleDetail', { capsuleId: 'cap-1', justCreated: true, fromCard: false });
});

test('a time that passed while waiting shows the error on Details and does not submit', async () => {
  await open();
  await toDetails();
  await press('Next: invite people');

  jest.useFakeTimers({ advanceTimers: true });
  jest.setSystemTime(Date.now() + 3 * 365 * 86_400_000);
  await fireEvent.press(screen.getByLabelText('Lock capsule'));
  jest.useRealTimers();

  expect(screen.getByText('Opening date must be in the future.')).toBeTruthy();
  expect(screen.getByLabelText('Capsule name')).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
});

test('closing a clean draft leaves at once, a dirty one asks first', async () => {
  await open();
  await press('Close');
  expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  mockNavigation.goBack.mockClear();

  await toDetails();
  await press('Back');
  await press('Close');
  expect(screen.getByText('Discard this capsule?')).toBeTruthy();
  expect(mockNavigation.goBack).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Discard'));
  expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
});

test('the last step has no Skip: Lock capsule locks with nobody invited', async () => {
  await open();
  await toDetails();
  await press('Next: invite people');
  expect(screen.queryByText('Skip')).toBeNull();
  expect(screen.getByText('3 of 3')).toBeTruthy();
  await press('Lock capsule');
  expect(submit.mock.calls[0][0].invitees).toEqual([]);
});

test('a group start has two steps and skips People', async () => {
  mockParams = { groupId: 'g1', groupUnlockHours: 24 };
  await open();
  expect(screen.getByText('1 of 2')).toBeTruthy();
  await toDetails();
  expect(screen.getByText('2 of 2')).toBeTruthy();
  await press('Lock capsule');

  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit.mock.calls[0][0].group).toEqual({ id: 'g1', name: 'Climbers' });
  expect(screen.queryByText('Who’s in?')).toBeNull();
});

test('a retry hands submit the same record of the lost attempt', async () => {
  submit.mockResolvedValue({ ok: false, reason: 'error', message: 'Failed to create capsule. Please try again.' });
  await open();
  await toDetails();
  await press('Next: invite people');
  await press('Lock capsule');
  await press('Next: invite people');
  await press('Lock capsule');

  expect(submit).toHaveBeenCalledTimes(2);
  expect(submit.mock.calls[0][1].lost).toBeDefined();
  expect(submit.mock.calls[1][1].lost).toBe(submit.mock.calls[0][1].lost);
});
