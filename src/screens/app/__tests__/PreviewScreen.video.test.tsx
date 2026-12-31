import React from 'react';
import { AppState } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import PreviewScreen from '../PreviewScreen';

// The camera and mic shut down just after Preview opens and can pause the clip
// that has only started. Preview has no pause button, so it has to start again.

const mockListeners: Record<string, (e: any) => void> = {};
const mockPlayer = {
  play: jest.fn(),
  pause: jest.fn(),
  addListener: jest.fn((name: string, fn: (e: any) => void) => {
    mockListeners[name] = fn;
    return { remove: jest.fn() };
  }),
};
jest.mock('expo-video', () => ({ useVideoPlayer: () => mockPlayer, VideoView: () => null }));
jest.mock('../../../lib/uploadQueue', () => ({ uploadQueue: { enqueue: jest.fn(), getTasks: jest.fn(() => []) } }));
jest.mock('../../../hooks/useEntitlements', () => ({ useEntitlements: () => ({ isPro: false, loading: false }) }));
jest.mock('../../../../modules/expo-video-stitcher', () => ({ trimVideo: jest.fn() }));
jest.mock('../../../lib/supabase', () => {
  const mockChain: any = { then: (resolve: (v: any) => void) => resolve({ data: [], error: null }) };
  for (const m of ['select', 'eq', 'not', 'in']) mockChain[m] = () => mockChain;
  return {
    supabase: {
      from: () => mockChain,
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    },
  };
});

const open = () => render(
  <PreviewScreen
    navigation={{ replace: jest.fn(), goBack: jest.fn(), setOptions: jest.fn() } as any}
    route={{ key: 'p', name: 'Preview', params: { uri: 'file:///a.mov', mediaType: 'video' } } as any}
  />,
  { wrapper: AllProviders },
);

test('a clip that gets paused starts again', async () => {
  await open();
  mockPlayer.play.mockClear();
  await act(async () => { mockListeners.playingChange({ isPlaying: false }); });
  expect(mockPlayer.play).toHaveBeenCalledTimes(1);
});

test('the clip starts again when the app comes back', async () => {
  const add = jest.spyOn(AppState, 'addEventListener');
  await open();
  mockPlayer.play.mockClear();
  await act(async () => { add.mock.calls.forEach(([, fn]) => (fn as (s: string) => void)('active')); });
  expect(mockPlayer.play).toHaveBeenCalled();
});
