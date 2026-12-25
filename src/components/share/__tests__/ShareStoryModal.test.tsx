import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { toast } from '../../../lib/toast';
import { sendStory } from '../../../lib/storyDestinations';
import ShareStoryModal, { ShareStoryProps } from '../ShareStoryModal';

jest.mock('../../../lib/supabase', () => {
  const mockChain: any = {};
  for (const m of ['select', 'eq', 'update']) mockChain[m] = () => mockChain;
  mockChain.single = () => Promise.resolve({ data: null, error: null });
  return {
    supabase: {
      from: () => mockChain,
      auth: {
        getSession: () => Promise.resolve({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
    },
  };
});
jest.mock('../../../lib/sentry', () => ({ reportError: jest.fn() }));
jest.mock('../../../lib/storyDestinations', () => ({ sendStory: jest.fn() }));

jest.mock('react-native-view-shot', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: React.forwardRef(({ children }: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({ capture: () => Promise.resolve('file:///card.jpg') }));
      return React.createElement(View, null, children);
    }),
  };
});

// The export copy is the one given onReady; the test fires it by hand.
const mockExport: { onReady?: () => void; onError?: () => void } = {};
jest.mock('../StoryCard', () => {
  const React = require('react');
  const { Text } = require('react-native');
  const card = (p: any) => {
    if (p.onReady) Object.assign(mockExport, { onReady: p.onReady, onError: p.onError });
    return React.createElement(Text, { testID: p.onReady ? 'export' : `preview-${p.style}` }, p.photos.map((x: any) => x.id).join(','));
  };
  return {
    StoryCard: card,
    StorySticker: card,
    photosShown: (_s: any, format: string, _a: any, photos: any[]) => photos.slice(0, format === 'several' ? 4 : 1),
  };
});

const photo = (id: string, uploaderId: string) => ({ id, uploaderId, url: id, cacheKey: id, thumbUrl: id, thumbCacheKey: id });
const onClose = jest.fn();
const base: ShareStoryProps = {
  visible: true,
  onClose,
  details: { title: 'Lake weekend', photos: 2, people: 2, opened: 'Aug 14' },
  words: { lead: 'We waited', big: '30 days', tail: 'to see these', line1: 'We waited 30 days', line2: 'to see these.', sticker: 'Worth the 30-day wait' },
  photos: [photo('theirs', 'sam'), photo('mine', 'me')],
  myId: 'me',
  nameOf: () => 'Sam Lee',
};
const ui = (p: Partial<ShareStoryProps> = {}) => (
  <AllProviders><ShareStoryModal {...base} {...p} /></AllProviders>
);
const card = () => screen.getByTestId('preview-full').props.children;
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const loaded = () => act(async () => mockExport.onReady!());
const REMINDER = /Sam took this one/;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(sendStory).mockResolvedValue('opened');
  toast.clear();
});

it('offers Several only with two photos, and no tabs for an award', async () => {
  const view = await render(ui());
  expect(screen.getByText('Several')).toBeTruthy();
  await view.rerender(ui({ photos: [photo('mine', 'me')] }));
  expect(screen.queryByText('Several')).toBeNull();
  expect(screen.getByText('Sticker')).toBeTruthy();
  expect(screen.queryByText('Choose a different photo')).toBeNull();
  await view.rerender(ui({ award: { label: 'Best smile', lead: 'My friends voted me', photoId: null } }));
  expect(screen.queryByText('One photo')).toBeNull();
  expect(screen.queryByText('Sticker')).toBeNull();
});

it('reminds only about other people\'s photos, and follows the chosen photo', async () => {
  await render(ui());
  expect(card()).toBe('mine,theirs');
  expect(screen.queryByText(REMINDER)).toBeNull();
  await press('Choose a different photo');
  await press('Photo 1 of 2');
  expect(card()).toBe('theirs,mine');
  expect(screen.getByText(REMINDER)).toBeTruthy();
});

it('waits for the photos, then sends once', async () => {
  await render(ui());
  await press('Snapchat');
  await press('Snapchat');
  expect(sendStory).not.toHaveBeenCalled();
  await loaded();
  expect(sendStory).toHaveBeenCalledTimes(1);
  expect(sendStory).toHaveBeenCalledWith('snapchat', { uri: 'file:///card.jpg', kind: 'card' });
});

it('offers Try again when a photo fails', async () => {
  await render(ui());
  await act(async () => mockExport.onError!());
  expect(screen.getByText("Couldn't load this photo.")).toBeTruthy();
  await press('Save');
  await press('Try again');
  expect(screen.queryByText("Couldn't load this photo.")).toBeNull();
  await loaded();
  expect(sendStory).not.toHaveBeenCalled();
});

it('gives up after 15 seconds', async () => {
  jest.useFakeTimers();
  await render(ui());
  await act(async () => { jest.advanceTimersByTime(15000); });
  expect(screen.getByText("Couldn't load this photo.")).toBeTruthy();
  jest.useRealTimers();
});

it('says how to fix a denied save', async () => {
  jest.mocked(sendStory).mockResolvedValue('denied');
  await render(ui());
  await loaded();
  await press('Save');
  expect(toast.get()).toMatchObject({ kind: 'error', message: 'Enable Photos access in Settings to save this.' });
});

it('sends nothing after being closed while waiting', async () => {
  const view = await render(ui());
  await press('Instagram');
  await view.rerender(ui({ visible: false }));
  await act(async () => mockExport.onReady?.());
  expect(sendStory).not.toHaveBeenCalled();
});
