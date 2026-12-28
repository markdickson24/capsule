import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { useWidgetSync } from '../useWidgetSync';
import { signCovers, fetchPhotoCovers } from '../../lib/capsuleCover';
import { blockStore } from '../../lib/blocks';
import { sessionStore } from '../../lib/sessionStore';
import * as store from '../../../modules/expo-live-activity/widgetStore';

jest.mock('../../../modules/expo-live-activity/widgetStore', () => ({
  isWidgetStoreAvailable: jest.fn(() => true),
  beginWidgetUser: jest.fn(async () => {}),
  saveWidgetCover: jest.fn(async () => true),
  writeWidgetSnapshot: jest.fn(async () => true),
  clearWidgetStore: jest.fn(async () => {}),
}));
jest.mock('../../lib/capsuleCover', () => ({ signCovers: jest.fn(), fetchPhotoCovers: jest.fn() }));
jest.mock('../../lib/sentry', () => ({ reportError: jest.fn() }));
jest.mock('../../lib/uploadQueue', () => ({
  uploadQueue: { getTasks: () => [], subscribe: () => () => {} },
}));

let mockRows: { data: unknown[] | null; error: unknown } = { data: [], error: null };
let mockOnFetch: () => void = () => {};
jest.mock('../../lib/supabase', () => {
  const mockBuilder = {
    select: () => mockBuilder,
    eq: () => mockBuilder,
    not: async () => { mockOnFetch(); return mockRows; },
  };
  return { supabase: { from: () => mockBuilder, rpc: async () => ({ data: 3, error: null }) } };
});

const sign = signCovers as jest.Mock;
const photos = fetchPhotoCovers as jest.Mock;
const write = store.writeWidgetSnapshot as jest.Mock;
const signIn = (id: string) => sessionStore.set({ user: { id } } as any);

const member = (id: string, over: Record<string, unknown> = {}) => ({
  role: 'contributor',
  archived_at: null,
  capsules: {
    id, owner_id: 'owner', title: id, status: 'active', unlock_at: '2099-01-01T00:00:00Z', unlock_mode: 'time',
    contribution_start_at: null, contribution_lock_at: null, created_at: '2026-01-01T00:00:00Z',
    unlocked_at: null, cover_key: null, ...over,
  },
});

const run = async (userId: string | null | undefined) => {
  await renderHook(() => useWidgetSync(userId));
  await act(async () => { await jest.advanceTimersByTimeAsync(1100); });
};
const written = () => JSON.parse(write.mock.calls[0][1]).capsules;

const initialAppState = AppState.currentState;
let appStateListener: (state: 'active' | 'background') => void;
async function emit(state: 'active' | 'background') {
  await act(async () => {
    AppState.currentState = state;
    appStateListener(state);
  });
}

describe('useWidgetSync', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.restoreAllMocks();
    signIn('me');
    AppState.currentState = 'active';
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      appStateListener = listener as typeof appStateListener;
      return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
    });
    mockOnFetch = () => {};
    mockRows = { data: [member('locked', { cover_key: 'k' })], error: null };
    sign.mockImplementation(async (keys: string[]) =>
      new Map(keys.map(k => [k, { url: `https://signed/${k}`, cacheKey: k }])));
    photos.mockResolvedValue({});
  });
  afterEach(() => {
    jest.useRealTimers();
    AppState.currentState = initialAppState;
  });

  it('writes a snapshot with the count and the owner cover', async () => {
    await run('me');
    expect(write).toHaveBeenCalledTimes(1);
    const [userId, , keep] = write.mock.calls[0];
    expect(userId).toBe('me');
    expect(written()[0]).toMatchObject({ id: 'locked', mediaCount: 3, state: 'locked' });
    expect(written()[0].coverFile).toMatch(/^locked-[0-9a-f]{8}\.jpg$/);
    expect(keep).toEqual([written()[0].coverFile]);
  });

  it('never requests photos for a locked capsule', async () => {
    mockRows = { data: [member('locked')], error: null };
    await run('me');
    expect(photos).not.toHaveBeenCalled();
    expect(written()[0].coverFile).toBeNull();
  });

  it('gives a blocked owner no cover', async () => {
    jest.spyOn(blockStore, 'get').mockReturnValue(new Set(['owner']));
    await run('me');
    expect(sign).toHaveBeenCalledWith([]);
    expect(store.saveWidgetCover).not.toHaveBeenCalled();
    expect(written()[0].coverFile).toBeNull();
    expect(write.mock.calls[0][2]).toEqual([]);
  });

  it('writes nothing when the user switches mid-pass', async () => {
    mockOnFetch = () => signIn('someone-else');
    await run('me');
    expect(write).not.toHaveBeenCalled();
    expect(store.saveWidgetCover).not.toHaveBeenCalled();
  });

  it('keeps the old snapshot when the fetch fails', async () => {
    mockRows = { data: null, error: { message: 'offline' } };
    await run('me');
    expect(write).not.toHaveBeenCalled();
    expect(store.clearWidgetStore).not.toHaveBeenCalled();
  });

  it('does nothing while the session is unknown', async () => {
    await run(undefined);
    expect(store.beginWidgetUser).not.toHaveBeenCalled();
    expect(store.clearWidgetStore).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('clears the store when signed out', async () => {
    await run(null);
    expect(store.clearWidgetStore).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
  });

  // iOS would suspend a pass begun here, and its timeout would fire on resume.
  it('starts no pass in the background, and writes on return', async () => {
    const fetched = jest.fn();
    mockOnFetch = fetched;
    await renderHook(() => useWidgetSync('me'));
    await emit('background');
    await act(async () => { await jest.advanceTimersByTimeAsync(1100); });
    expect(store.beginWidgetUser).not.toHaveBeenCalled();
    expect(fetched).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();

    await emit('active');
    await act(async () => { await jest.advanceTimersByTimeAsync(1100); });
    expect(write).toHaveBeenCalledTimes(1);
  });

  // Control Centre or a system prompt over the app: JS keeps running.
  it('still syncs while inactive', async () => {
    AppState.currentState = 'inactive';
    await run('me');
    expect(write).toHaveBeenCalledTimes(1);
  });
});
