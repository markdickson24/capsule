import React from 'react';
import { render, waitFor, screen, fireEvent, act } from '@testing-library/react-native';
import { useVideoPlayer } from 'expo-video';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { toast } from '../../../lib/toast';
import MediaViewerModal, { MediaItem } from '../MediaViewer';

type Result = { data?: unknown; error: unknown };
let mockUpdate: () => Promise<Result>;
let mockInsert: () => Promise<Result>;
let mockDelete: () => Promise<Result>;
let mockRows: unknown[] = [];

jest.mock('../../../lib/supabase', () => {
  function mockBuilder() {
    let op: (() => Promise<Result>) | null = null;
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      order: () => chain,
      range: () => chain,
      update: () => { op = mockUpdate; return chain; },
      insert: () => { op = mockInsert; return chain; },
      delete: () => { op = mockDelete; return chain; },
      then: (resolve: any, reject: any) =>
        (op ? op() : Promise.resolve({ data: mockRows, error: null })).then(resolve, reject),
    };
    return chain;
  }
  return { supabase: { from: mockBuilder, auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: jest.fn() } } }) } } };
});

const item = (over: Partial<MediaItem> = {}): MediaItem => ({
  id: 'm1', storage_key: 'k1', uploader_id: 'u2', uploaded_at: '2026-01-01T00:00:00.000Z',
  mediaType: 'photo', signedUrl: 'https://x/first', ...over,
});

const viewer = (items: MediaItem[]) => (
  <AllProviders>
    <MediaViewerModal items={items} startIndex={0} capsuleId="c1" currentUserId="me" onClose={jest.fn()} onCaptionSave={jest.fn()} />
  </AllProviders>
);

const mine = { id: 'r1', media_id: 'm1', user_id: 'me', emoji: '❤️' };

async function pick(emoji: string) {
  await fireEvent.press(screen.getByLabelText('Add reaction'));
  await fireEvent.press(screen.getByText(emoji));
}

describe('MediaViewer reactions', () => {
  let toastError: jest.SpyInstance;
  beforeEach(() => {
    sessionStore.set({ user: { id: 'me' } } as any);
    mockRows = [mine];
    mockUpdate = () => Promise.resolve({ data: [{ id: 'r1' }], error: null });
    mockInsert = () => Promise.resolve({ error: null });
    mockDelete = () => Promise.resolve({ error: null });
    toastError = jest.spyOn(toast, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  async function open() {
    await render(viewer([item()]));
  }

  it('goes back to the old emoji when the swap changes no row', async () => {
    mockUpdate = () => Promise.resolve({ data: [], error: null });
    await open();
    await waitFor(() => expect(screen.getByText('❤️')).toBeTruthy());

    await pick('😂');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't change your reaction. Try again."));
    expect(screen.getByText('❤️')).toBeTruthy();
    expect(screen.queryByText('😂')).toBeNull();
  });

  it('keeps an accepted swap', async () => {
    await open();
    await waitFor(() => expect(screen.getByText('❤️')).toBeTruthy());

    await pick('😂');
    expect(screen.getByText('😂')).toBeTruthy();
    expect(screen.queryByText('❤️')).toBeNull();
    expect(toastError).not.toHaveBeenCalled();
  });

  it('lets a newer tap win over an older failed swap', async () => {
    let failFirst!: (r: Result) => void;
    mockUpdate = () => new Promise(res => { failFirst = res; });
    await open();
    await waitFor(() => expect(screen.getByText('❤️')).toBeTruthy());

    await pick('😂');
    mockUpdate = () => Promise.resolve({ data: [{ id: 'r1' }], error: null });
    await pick('🔥');
    await act(async () => { failFirst({ data: [], error: null }); });
    expect(screen.getByText('🔥')).toBeTruthy();
    expect(screen.queryByText('❤️')).toBeNull();
  });

  it('takes back a reaction that could not be added', async () => {
    mockRows = [];
    mockInsert = () => Promise.reject(new Error('offline'));
    await open();

    await pick('🔥');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't add your reaction. Try again."));
    expect(screen.queryByText('🔥')).toBeNull();
  });

  it('puts a reaction back when removing it fails', async () => {
    mockDelete = () => Promise.resolve({ error: { message: 'no' } });
    await open();
    await waitFor(() => expect(screen.getByText('❤️')).toBeTruthy());

    await fireEvent.press(screen.getByText('❤️'));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't remove your reaction. Try again."));
    expect(screen.getByText('❤️')).toBeTruthy();
  });
});

describe('MediaViewer video slide', () => {
  const play = jest.fn();
  // Like expo-video: a new player only when the source changes.
  beforeEach(() => {
    play.mockClear();
    mockRows = [];
    (useVideoPlayer as jest.Mock).mockReset();
    (useVideoPlayer as jest.Mock).mockImplementation((source: string) =>
      React.useMemo(() => ({ play: () => play(source), pause: jest.fn() }), [source]));
  });
  const sources = () => new Set((useVideoPlayer as jest.Mock).mock.calls.map(c => c[0]));
  const video = (signedUrl: string) => item({ mediaType: 'video', signedUrl });

  it('keeps its first URL when the list is re-signed', async () => {
    const { rerender } = await render(viewer([video('https://x/first')]));
    await rerender(viewer([video('https://x/second')]));
    expect(sources()).toEqual(new Set(['https://x/first']));
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('plays once a URL that was still missing arrives', async () => {
    const { rerender } = await render(viewer([video('')]));
    await rerender(viewer([video('https://x/first')]));
    await rerender(viewer([video('https://x/second')]));
    expect(sources()).toEqual(new Set(['', 'https://x/first']));
    expect(play).toHaveBeenLastCalledWith('https://x/first');
  });
});
