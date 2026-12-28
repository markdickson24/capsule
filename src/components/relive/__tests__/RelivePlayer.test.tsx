import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import type { MediaItem } from '../../capsule/MediaViewer';
import RelivePlayer from '../RelivePlayer';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.mock('../../../lib/supabase', () => {
  const mockChain: any = new Proxy({}, {
    get: (_, key) => (key === 'then'
      ? (resolve: (v: unknown) => void) => resolve({ data: [], error: null })
      : () => mockChain),
  });
  return {
    supabase: {
      from: () => mockChain,
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: jest.fn() } } }) },
    },
  };
});

// Unlike test/setup.ts's, one player per mounted slide, so its calls can be read.
const mockPlayers: Record<string, any> = {};
jest.mock('expo-video', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    useVideoPlayer: (url: string, setup: (p: any) => void) => React.useState(() => {
      const p = { play: jest.fn(), pause: jest.fn(), muted: false, loop: false, currentTime: 0, audioMixingMode: 'doNotMix' };
      setup(p);
      mockPlayers[url] = p;
      return p;
    })[0],
    VideoView: (props: any) => React.createElement(View, props),
  };
});

const item = (id: string, mediaType: 'photo' | 'video' = 'photo'): MediaItem => ({
  id, mediaType, storage_key: `c/${id}`, uploader_id: 'theo',
  uploaded_at: '2026-07-17T22:47:00.000Z', signedUrl: `https://x/${id}`,
});
const items = [item('a'), item('b', 'video'), item('c')];

const handlers = () => ({ onPage: jest.fn(), onClose: jest.fn(), onEndAction: jest.fn(), onShareStory: jest.fn() });
function player(over: Partial<React.ComponentProps<typeof RelivePlayer>> = {}) {
  return (
    <AllProviders>
      <RelivePlayer
        visible
        items={items}
        startPage={-1}
        title="Lake weekend"
        waitLine="We waited 30 days to see these"
        cover={null}
        colors={['#000000', '#111111']}
        people={[{ id: 'theo', name: 'Theo', avatarUrl: null }]}
        currentUserId="me"
        endAction={{ kind: 'vote', label: 'Vote on awards', disabled: false, icon: 'trophy' }}
        canShareStory
        {...handlers()}
        {...over}
      />
    </AllProviders>
  );
}

const tap = (label: string) => fireEvent.press(screen.getByLabelText(label));
const onItem = (n: number, of = 3) => screen.queryByLabelText(new RegExp(`by Theo, .*, ${n} of ${of}$`));

test('title page first, taps walk the pages both ways, the last goes to the end', async () => {
  const onPage = jest.fn();
  await render(player({ onPage }));
  expect(screen.getByText('We waited 30 days to see these')).toBeTruthy();
  await tap('Start');
  expect(onItem(1)).toBeTruthy();
  await tap('Back');
  expect(screen.getByText('Tap to start')).toBeTruthy();
  await tap('Start');
  await tap('Next');
  await tap('Next');
  await tap('Next');
  expect(screen.getByText('That’s all 3')).toBeTruthy();
  expect(screen.queryByLabelText('Next')).toBeNull();
  expect(onPage.mock.calls.map(c => c[0])).toEqual([-1, 0, -1, 0, 1, 2, 3]);
});

test('a video plays when it is current, and a hold pauses it without moving on', async () => {
  await render(player({ startPage: 0 }));
  const video = mockPlayers['https://x/b'];
  expect(video.play).not.toHaveBeenCalled();
  await tap('Next');
  expect(video.play).toHaveBeenCalledTimes(1);
  expect(video.audioMixingMode).toBe('auto');
  await tap('Mute');
  expect(video.muted).toBe(true);
  expect(screen.getByLabelText('Unmute')).toBeTruthy();

  // Through the real press handling: down, 200ms, up.
  jest.useFakeTimers();
  const zone = screen.getByLabelText('Next');
  const touch = { nativeEvent: { touches: [], changedTouches: [], pageX: 1, pageY: 1, timestamp: 0 }, persist() {}, currentTarget: { measure() {} } };
  video.pause.mockClear();
  await act(async () => { zone.props.onResponderGrant(touch); jest.advanceTimersByTime(400); });
  expect(video.pause).toHaveBeenCalled();
  await act(async () => { zone.props.onResponderRelease(touch); jest.advanceTimersByTime(400); });
  expect(video.play).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText(/^Video by Theo, .*, 2 of 3$/)).toBeTruthy();
  // A touch taken away mid-hold resumes too.
  await act(async () => { zone.props.onResponderGrant(touch); jest.advanceTimersByTime(400); });
  await act(async () => { zone.props.onResponderTerminate(touch); jest.advanceTimersByTime(400); });
  expect(video.play).toHaveBeenCalledTimes(3);
  jest.useRealTimers();

  video.pause.mockClear();
  await tap('Next');
  expect(video.pause).toHaveBeenCalled();
});

test('with the reaction picker open a tap only closes it, on either side', async () => {
  await render(player({ startPage: 0 }));
  for (const side of ['Next', 'Back']) {
    await tap('Add reaction');
    await tap(side);
    expect(screen.getByLabelText('Add reaction')).toBeTruthy();
    expect(onItem(1)).toBeTruthy();
  }
});

test('the end page offers only what is available, and acts after the player has gone', async () => {
  const h = handlers();
  const view = await render(player({ ...h, startPage: 3, endAction: null, canShareStory: false }));
  expect(screen.getByLabelText('Replay')).toBeTruthy();
  expect(screen.queryByLabelText('Vote on awards')).toBeNull();
  expect(screen.queryByLabelText('Share to story')).toBeNull();

  await view.rerender(player({ ...h, startPage: 3 }));
  const { onDismiss } = screen.getByTestId('relive-player').props;
  await tap('Vote on awards');
  expect(h.onClose).toHaveBeenCalled();
  expect(h.onEndAction).not.toHaveBeenCalled();
  await view.rerender(player({ ...h, startPage: 3, visible: false }));
  await act(async () => { onDismiss(); });
  expect(h.onEndAction).toHaveBeenCalledTimes(1);
});

test('a list replaced while playing keeps the same photo, and an emptied one closes', async () => {
  const h = handlers();
  const view = await render(player({ ...h, startPage: 1 }));
  await view.rerender(player({ ...h, startPage: 1, items: [item('z'), ...items] }));
  expect(screen.getByLabelText(/^Video by Theo, .*, 3 of 4$/)).toBeTruthy();
  await view.rerender(player({ ...h, startPage: 1, items: [] }));
  expect(h.onClose).toHaveBeenCalled();
});

test('each opening starts over', async () => {
  const view = await render(player({ startPage: -1 }));
  await tap('Start');
  await view.rerender(player({ visible: false }));
  await view.rerender(player({ startPage: 2 }));
  expect(onItem(3)).toBeTruthy();
});
