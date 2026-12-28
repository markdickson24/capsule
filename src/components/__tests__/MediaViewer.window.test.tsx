import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../test/renderWithProviders';
import MediaViewerModal, { MediaItem } from '../capsule/MediaViewer';

// A dorm week has thousands of items: the viewer may only mount the ones near
// the one on screen, and must have the next one there before it slides to it.

jest.mock('../../lib/supabase', () => {
  const chain: any = new Proxy({}, {
    get: (_, key) => (key === 'then'
      ? (resolve: (v: unknown) => void) => resolve({ data: [], error: null })
      : () => chain),
  });
  return {
    supabase: {
      from: () => chain,
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: jest.fn() } } }) },
    },
  };
});

const items: MediaItem[] = Array.from({ length: 2300 }, (_, i) => ({
  id: `m${i}`,
  storage_key: `c/${i}.jpg`,
  uploader_id: 'u',
  uploaded_at: '2026-06-01T00:00:00.000Z',
  mediaType: 'photo',
  signedUrl: `https://x/${i}.jpg`,
}));

const viewer = (list: MediaItem[], startIndex: number) => (
  <AllProviders>
    <MediaViewerModal items={list} startIndex={startIndex} capsuleId="c" currentUserId="me" onClose={jest.fn()} onCaptionSave={jest.fn()} />
  </AllProviders>
);
const moderated = (uploader_id: string) => (
  <AllProviders>
    <MediaViewerModal
      items={[{ ...items[0], uploader_id }]} startIndex={0} capsuleId="c" currentUserId="me" onClose={jest.fn()} onCaptionSave={jest.fn()}
      moderation={{ early: false, groupId: 'g', groupName: 'Owen Hall', uploader: () => undefined, photoRemoved: jest.fn(), personRemoved: jest.fn() } as any}
    />
  </AllProviders>
);
const mounted = () => screen.queryAllByTestId(/^viewer-slide-/).map(v => v.props.testID.replace('viewer-slide-', ''));

/** One finger dragged sideways by `dx`, as the responder system reports it. */
async function swipe(dx: number) {
  const touch = (x: number, time: number) => ({
    nativeEvent: { touches: [{ pageX: x, pageY: 300 }] },
    touchHistory: {
      numberActiveTouches: 1,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: time,
      touchBank: [{
        touchActive: true,
        startPageX: 200, startPageY: 300, startTimeStamp: 1,
        previousPageX: 200, previousPageY: 300, previousTimeStamp: 1,
        currentPageX: x, currentPageY: 300, currentTimeStamp: time,
      }],
    },
  });
  const surface = screen.getByTestId('viewer-surface');
  await act(async () => {
    surface.props.onResponderGrant(touch(200, 1));
    surface.props.onResponderMove(touch(200 + dx, 2));
    surface.props.onResponderRelease(touch(200 + dx, 3));
  });
}

test('opens deep in a long list with only the nearby slides, each in its own place', async () => {
  await render(viewer(items, 1000));
  expect(mounted()).toEqual(['m998', 'm999', 'm1000', 'm1001', 'm1002']);
  expect(screen.getByTestId('viewer-slide-m1000')).toHaveStyle({ position: 'absolute', left: 1000 * require('react-native').Dimensions.get('window').width });
  expect(screen.getByText('1,001 of 2,300')).toBeTruthy();
});

test('the top bar names who took the one on screen and where it is', async () => {
  await render(
    <AllProviders>
      <MediaViewerModal items={items.slice(0, 20)} startIndex={0} capsuleId="c" currentUserId="me" onClose={jest.fn()} onCaptionSave={jest.fn()}
        people={[{ id: 'u', name: 'Sam', avatarUrl: null }]} />
    </AllProviders>,
  );
  expect(screen.getByText('Sam')).toBeTruthy();
  expect(screen.getByText('1 of 20')).toBeTruthy();
});

test('moving on mounts the next, and lets go of the far one', async () => {
  await render(viewer(items, 1000));
  await swipe(-300);
  expect(screen.getByText('1,002 of 2,300')).toBeTruthy();
  expect(mounted()).toEqual(['m999', 'm1000', 'm1001', 'm1002', 'm1003']);
  await swipe(300);
  await swipe(300);
  expect(screen.getByText('1,000 of 2,300')).toBeTruthy();
  expect(mounted()).toEqual(['m997', 'm998', 'm999', 'm1000', 'm1001']);
});

test('items going from before the one on screen moves the window with it', async () => {
  const view = await render(viewer(items, 1000));
  await view.rerender(viewer(items.slice(900), 1000));
  expect(screen.getByText('101 of 1,400')).toBeTruthy();
  expect(mounted()).toEqual(['m998', 'm999', 'm1000', 'm1001', 'm1002']);
  await fireEvent.press(screen.getByLabelText('Close'));
});

// "Remove" as a word beside Report and Save took too much room.
test('the owner of an early look group gets at most three buttons beside the reactions, all icons', async () => {
  const view = await render(moderated('someone'));
  for (const label of ['Report', 'Save to Photos', 'Remove']) expect(screen.getByLabelText(label)).toBeTruthy();
  expect(screen.queryByText('Remove')).toBeNull();
  await view.rerender(moderated('me'));
  for (const label of ['Edit caption', 'Save to Photos', 'Remove']) expect(screen.getByLabelText(label)).toBeTruthy();
  expect(screen.queryByLabelText('Report')).toBeNull();
});
