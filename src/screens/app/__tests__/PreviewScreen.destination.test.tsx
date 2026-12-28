import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { uploadQueue } from '../../../lib/uploadQueue';
import { deleteSharedCopies } from '../../../lib/sharedFiles';
import { toast } from '../../../lib/toast';
import { trimVideo } from '../../../../modules/expo-video-stitcher';
import PreviewScreen from '../PreviewScreen';

// The wiring from the pill and the button to the upload queue and the create flow.

jest.mock('../../../lib/uploadQueue', () => ({ uploadQueue: { enqueue: jest.fn(), getTasks: jest.fn(() => []) } }));
jest.mock('../../../lib/sharedFiles', () => ({ deleteSharedCopies: jest.fn() }));
jest.mock('../../../lib/toast', () => ({
  toast: { error: jest.fn(), show: jest.fn(), get: () => null, subscribe: () => () => {} },
}));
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
let mockOffline = false;
let mockCount: () => Promise<any>;

jest.mock('../../../lib/supabase', () => {
  const mockChain: any = { then: (resolve: (v: any) => void) => resolve(mockOffline ? { data: null, error: new Error('offline') } : { data: mockRows, error: null }) };
  for (const m of ['select', 'eq', 'not', 'in']) mockChain[m] = () => mockChain;
  return {
    supabase: {
      from: () => mockChain,
      rpc: () => mockCount(),
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    },
  };
});

const navigation = { replace: jest.fn(), goBack: jest.fn(), setOptions: jest.fn() };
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
  mockOffline = false;
  mockCount = () => Promise.resolve({ data: 3, error: null });
  jest.clearAllMocks();
  jest.mocked(uploadQueue.enqueue).mockResolvedValue('saved');
  return AsyncStorage.clear();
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

test('the capture time goes to the queue and into the create flow', async () => {
  const takenAt = '2026-07-17T22:47:05.000Z';
  await open({ targetCapsuleId: 'ski', takenAt });
  await fireEvent.press(await screen.findByLabelText('Add to Ski Trip'));

  await waitFor(() => expect(uploadQueue.enqueue).toHaveBeenCalledWith([expect.objectContaining({ takenAt })]));
});

test('several items each keep their own capture time', async () => {
  mockRows = [];
  await open({ media: [
    { uri: 'file:///a.jpg', mediaType: 'photo', takenAt: '2026-07-17T10:00:00.000Z' },
    { uri: 'file:///b.jpg', mediaType: 'photo' },
  ] });
  await waitFor(() => screen.getByLabelText('Create a capsule'));
  await act(async () => { await fireEvent.press(screen.getByLabelText('Create a capsule')); });

  const { pendingMedia } = navigation.replace.mock.calls[0][1];
  expect(pendingMedia.map((m: any) => m.takenAt)).toEqual(['2026-07-17T10:00:00.000Z', undefined]);
});

const press = (label: string | RegExp) => act(async () => { await fireEvent.press(screen.getByLabelText(label)); });

test('the iOS back swipe is off, so a shot cannot be dropped unasked', async () => {
  await open();
  expect(navigation.setOptions).toHaveBeenCalledWith({ gestureEnabled: false });
});

test('with no signal the last list is used and the shot can be queued', async () => {
  const first = await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Add to Ski Trip'));
  await first.unmount();
  mockOffline = true;
  mockCount = () => Promise.reject(new Error('offline'));
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Add to Ski Trip'));
  await press('Add to Ski Trip');
  await waitFor(() => expect(uploadQueue.enqueue).toHaveBeenCalledTimes(1));
});

test('no signal and no list: the capsule already in hand still takes the shot', async () => {
  mockOffline = true;
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Add to 1 capsule'));
  await press('Add to 1 capsule');
  await waitFor(() => expect(uploadQueue.enqueue).toHaveBeenCalledWith([expect.objectContaining({ capsuleId: 'ski' })]));
});

test('a refused upload stays on Preview and keeps the files', async () => {
  jest.mocked(uploadQueue.enqueue).mockRejectedValue(new Error('No space left'));
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Add to Ski Trip'));
  await press('Add to Ski Trip');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No space left'));
  expect(navigation.replace).not.toHaveBeenCalled();
  expect(deleteSharedCopies).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Add to Ski Trip').props.accessibilityState.disabled).toBe(false);
});

test('shared copies go only once the queue has saved its own', async () => {
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Add to Ski Trip'));
  await press('Add to Ski Trip');
  await waitFor(() => expect(deleteSharedCopies).toHaveBeenCalledWith(['file:///a.jpg', undefined]));
});

test('a queue holding the shot only in memory keeps the shared copy', async () => {
  jest.mocked(uploadQueue.enqueue).mockResolvedValue('memory');
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Add to Ski Trip'));
  await press('Add to Ski Trip');
  await waitFor(() => expect(navigation.replace).toHaveBeenCalled());
  expect(deleteSharedCopies).not.toHaveBeenCalled();
});

test('discarding while the capsule is being checked posts nothing', async () => {
  let answer!: (v: any) => void;
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Add to Ski Trip'));
  mockCount = () => new Promise(resolve => { answer = resolve; });
  await press('Add to Ski Trip');
  await press('Discard');
  await act(async () => { await fireEvent.press(screen.getAllByLabelText('Discard').at(-1)!); });
  await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
  await act(async () => { answer({ data: 0, error: null }); });
  expect(uploadQueue.enqueue).not.toHaveBeenCalled();
  expect(deleteSharedCopies).toHaveBeenCalledWith(['file:///a.jpg', undefined]);
});

test('items already queued count towards the photo cap', async () => {
  jest.mocked(uploadQueue.getTasks).mockReturnValueOnce(Array(500).fill({}) as any);
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Add to Ski Trip'));
  await press('Add to Ski Trip');
  expect(uploadQueue.enqueue).not.toHaveBeenCalled();
});

test('a capsule count that never answers does not hold the shot', async () => {
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Add to Ski Trip'));
  mockCount = () => new Promise(() => {});
  jest.useFakeTimers();
  await press('Add to Ski Trip');
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(uploadQueue.enqueue).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});

test('an opened Pro capsule keeps the 120 second limit', async () => {
  mockRows = [{ ...ski, capsules: { ...ski.capsules, status: 'unlocked', owner_id: 'other', owner: { subscription_tier: 'pro' } } }, lake];
  await open({ targetCapsuleId: 'ski', uri: 'file:///v.mp4', mediaType: 'video', durationMs: 100_000 });
  await waitFor(() => screen.getByLabelText('Choose capsules, Ski Trip'));
  expect(screen.getByText('Already open · 3 inside')).toBeTruthy();
  await press('Add to Ski Trip');
  await waitFor(() => expect(uploadQueue.enqueue).toHaveBeenCalledTimes(1));
  expect(trimVideo).not.toHaveBeenCalled();
});

test('a capsule that refuses photos is shown, disabled and never preselected', async () => {
  mockRows = [{ ...ski, capsules: { ...ski.capsules, owner_id: 'other', contribution_lock_at: '2020-01-01T12:00:00.000Z' } as any }];
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Choose a capsule'));
  await press('Choose a capsule');
  const row = screen.getByLabelText('Ski Trip, Closed to new photos');
  expect(row.props.accessibilityState).toEqual({ checked: false, disabled: true });
});

test('a single over-long clip offers no "skip"', async () => {
  await open({ targetCapsuleId: 'ski', uri: 'file:///v.mp4', mediaType: 'video', durationMs: 100_000 });
  await waitFor(() => screen.getByLabelText('Add to Ski Trip'));
  await press('Add to Ski Trip');
  await waitFor(() => screen.getByLabelText('Trim to first 30 seconds and post'));
  expect(screen.queryByLabelText('Skip this clip')).toBeNull();
});
