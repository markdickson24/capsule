import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { uploadQueue } from '../../../lib/uploadQueue';
import PreviewScreen from '../PreviewScreen';

// The wiring from the pill and the button to the upload queue and the create flow.

jest.mock('../../../lib/uploadQueue', () => ({ uploadQueue: { enqueue: jest.fn() } }));
jest.mock('../../../hooks/useEntitlements', () => ({ useEntitlements: () => ({ isPro: false, loading: false }) }));
jest.mock('../../../../modules/expo-video-stitcher', () => ({ trimVideo: jest.fn() }));

const mockCapsule = (id: string, title: string, unlock_at: string) => ({
  capsule_id: id,
  capsules: {
    id, title, status: 'active', owner_id: 'user-1', cover_key: null,
    unlock_at, unlock_mode: 'time', owner: { subscription_tier: 'free' },
  },
});
let mockRows: ReturnType<typeof mockCapsule>[] = [];

jest.mock('../../../lib/supabase', () => {
  const mockChain: any = { then: (resolve: (v: any) => void) => resolve({ data: mockRows, error: null }) };
  for (const m of ['select', 'eq', 'not', 'in']) mockChain[m] = () => mockChain;
  return {
    supabase: {
      from: () => mockChain,
      rpc: () => Promise.resolve({ data: 3, error: null }),
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    },
  };
});

const navigation = { replace: jest.fn(), goBack: jest.fn() };
const open = (params: object = {}) => render(
  <PreviewScreen
    navigation={navigation as any}
    route={{ key: 'p', name: 'Preview', params: { uri: 'file:///a.jpg', mediaType: 'photo', ...params } } as any}
  />,
  { wrapper: AllProviders },
);

const lake = mockCapsule('lake', 'Lake Weekend', '2099-01-04T12:00:00.000Z');
const ski = mockCapsule('ski', 'Ski Trip', '2099-02-04T12:00:00.000Z');

beforeEach(() => {
  cache.clear();
  sessionStore.set({ user: { id: 'user-1' } } as any);
  mockRows = [lake, ski];
  jest.clearAllMocks();
});

test('a preselected capsule posts to the queue with the typed caption', async () => {
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Add to Ski Trip'));
  await fireEvent.changeText(screen.getByLabelText('Caption'), 'First snow');
  await fireEvent.press(screen.getByLabelText('Add to Ski Trip'));

  await waitFor(() => expect(uploadQueue.enqueue).toHaveBeenCalledTimes(1));
  expect(uploadQueue.enqueue).toHaveBeenCalledWith([
    expect.objectContaining({ capsuleId: 'ski', uri: 'file:///a.jpg', mediaType: 'photo', caption: 'First snow' }),
  ]);
  expect(navigation.replace).toHaveBeenCalledWith('CapsuleDetail', { capsuleId: 'ski' });
});

test('ticking a second capsule changes the button', async () => {
  await open({ targetCapsuleId: 'ski' });
  await fireEvent.press(await screen.findByLabelText('Choose capsules, Ski Trip'));
  await fireEvent.press(screen.getByLabelText(/^Lake Weekend,/));

  expect(screen.getByLabelText('Add to 2 capsules')).toBeTruthy();
  expect(screen.getByLabelText(/^Lake Weekend,/).props.accessibilityState.checked).toBe(true);
});

test('with no capsule the button opens the create flow with the caption', async () => {
  mockRows = [];
  await open();
  await waitFor(() => screen.getByLabelText('Create a capsule'));
  await fireEvent.changeText(screen.getByLabelText('Caption'), 'Keep this');
  await act(async () => { await fireEvent.press(screen.getByLabelText('Create a capsule')); });

  expect(navigation.replace).toHaveBeenCalledWith('CreateCapsule', {
    pendingMedia: [expect.objectContaining({ uri: 'file:///a.jpg', caption: 'Keep this' })],
  });
});
