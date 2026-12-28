import React from 'react';
import { AppState } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { toast } from '../../../lib/toast';
import CapsuleDetailScreen from '../CapsuleDetailScreen';

// Real cases: flaky signal replacing an open capsule with a dead end, a deleted
// capsule, and slow answers from before the unlock landing after it.

const CAPSULE_ID = 'c-load';
const OWNER_ID = 'owner-1';
const LOCKED_TEXT = "Opens when everyone's together";

let mockAppStateListener: (state: string) => void;
let mockRealtime: (payload: any) => void;
/** Answers per table, used in order; the last one repeats. */
let mockAnswers: Record<string, any[]>;
let mockCalls: Record<string, number>;

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    const chain: any = {};
    for (const name of ['select', 'eq', 'neq', 'in', 'is', 'not', 'filter', 'order', 'limit', 'range', 'single', 'maybeSingle', 'insert', 'update', 'delete']) {
      chain[name] = () => chain;
    }
    chain.then = (resolve: any, reject: any) => {
      mockCalls[table] = (mockCalls[table] ?? 0) + 1;
      const queue = mockAnswers[table];
      const answer = !queue ? { data: [], error: null } : queue.length > 1 ? queue.shift() : queue[0];
      return Promise.resolve(answer).then(resolve, reject);
    };
    return chain;
  }
  const channel: any = {
    on: (_type: string, _filter: any, cb: any) => { mockRealtime = cb; return channel; },
    subscribe: () => channel,
  };
  return {
    supabase: {
      from: mockBuilder,
      rpc: jest.fn(() => Promise.resolve({ data: null, error: null })),
      storage: {
        from: () => ({
          createSignedUrls: (keys: string[]) => Promise.resolve({ data: keys.map(k => ({ signedUrl: `https://x/${k}` })), error: null }),
          remove: () => Promise.resolve({ data: null, error: null }),
        }),
      },
      channel: () => channel,
      removeChannel: jest.fn(),
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: jest.fn() } } }) },
    },
    getFreshAccessToken: jest.fn(() => Promise.resolve('test-token')),
    getFreshSession: jest.fn(() => Promise.resolve({ accessToken: 'test-token', userId: 'owner-1' })),
  };
});

const row = (over: object = {}) => ({
  id: CAPSULE_ID,
  owner_id: OWNER_ID,
  title: 'Trip',
  status: 'active',
  unlock_at: '2030-01-01T00:00:00.000Z',
  unlock_mode: 'proximity',
  owner_preview_locked: true,
  contribution_lock_at: null,
  contribution_start_at: null,
  created_at: '2025-01-01T00:00:00.000Z',
  occasion: 'general',
  owner: { subscription_tier: 'free' },
  ...over,
});
const ok = (over?: object) => ({ data: row(over), error: null });
const OFFLINE = { data: null, error: { message: 'Network request failed' } };
const GONE = { data: null, error: { code: 'PGRST116', message: 'no rows' } };
const MEMBERS = {
  data: [{
    user_id: OWNER_ID, role: 'owner', joined_at: '2025-01-01T00:00:00.000Z', archived_at: null,
    checkin_at: null, live_activity_override: null, users: { display_name: 'Owner', avatar_url: null },
  }],
  error: null,
};
const PHOTO = {
  data: [{ id: 'm1', storage_key: 'a.jpg', alt_storage_key: null, thumbnail_key: null, uploader_id: OWNER_ID, uploaded_at: '2025-02-01T00:00:00.000Z', media_type: 'photo', caption: null }],
  error: null,
};
const NONE = { data: [], error: null };

function deferred() {
  let resolve!: (v: any) => void;
  const promise = new Promise<any>(r => { resolve = r; });
  return { promise, resolve };
}

const open = () => render(
  <AllProviders>
    <CapsuleDetailScreen
      route={{ key: 'CapsuleDetail', name: 'CapsuleDetail', params: { capsuleId: CAPSULE_ID } } as any}
      navigation={{ navigate: jest.fn(), goBack: jest.fn(), setOptions: jest.fn(), addListener: jest.fn(() => jest.fn()), isFocused: jest.fn(() => true) } as any}
    />
  </AllProviders>,
);
const foreground = () => act(async () => { mockAppStateListener('active'); });
const unlockLive = () => act(async () => {
  const { owner, ...bare } = row({ status: 'unlocked' });
  mockRealtime({ new: bare });
});

describe('CapsuleDetailScreen loading', () => {
  beforeEach(() => {
    cache.clear();
    toast.clear();
    mockCalls = {};
    mockAnswers = { capsules: [ok()], capsule_members: [MEMBERS] };
    sessionStore.set({ user: { id: OWNER_ID } } as any);
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((event: string, cb: (state: string) => void) => {
      if (event === 'change') mockAppStateListener = cb;
      return { remove: jest.fn() };
    }) as any);
  });
  afterEach(() => jest.restoreAllMocks());

  it('keeps the open capsule when a refresh fails', async () => {
    mockAnswers.capsules = [ok(), OFFLINE];
    await open();
    await waitFor(() => expect(screen.getByText('Trip')).toBeTruthy());
    await foreground();
    expect(screen.getByText('Trip')).toBeTruthy();
    expect(screen.queryByText(/load/i)).toBeNull();
    expect(toast.get()).toBeNull();
  });

  it('says so when a pull to refresh fails', async () => {
    mockAnswers.capsules = [ok(), OFFLINE];
    await open();
    await waitFor(() => expect(screen.getByText('Trip')).toBeTruthy());
    const [list] = screen.container.queryAll((n: any) => !!n.props.refreshControl);
    await act(async () => { await list.props.refreshControl.props.onRefresh(); });
    expect(toast.get()?.message).toBe("Couldn't refresh. Pull down to try again.");
    expect(screen.getByText('Trip')).toBeTruthy();
  });

  it('offers Try again when the first load fails, and it recovers', async () => {
    mockAnswers.capsules = [OFFLINE, ok()];
    await open();
    await waitFor(() => expect(screen.getByText("Couldn't load this capsule.")).toBeTruthy());
    expect(screen.getByLabelText('Back')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(screen.getByText('Trip')).toBeTruthy());
  });

  it('treats a thrown load as a failed one', async () => {
    const thrown = deferred();
    mockAnswers.capsules = [thrown.promise.then(() => { throw new Error('boom'); })];
    await open();
    await act(async () => { thrown.resolve(null); });
    await waitFor(() => expect(screen.getByText("Couldn't load this capsule.")).toBeTruthy());
  });

  it('replaces the open capsule once it is gone, and recovers if it comes back', async () => {
    mockAnswers.capsules = [ok(), GONE, ok()];
    await open();
    await waitFor(() => expect(screen.getByText('Trip')).toBeTruthy());
    await foreground();
    expect(screen.getByText("This capsule isn't available anymore. It may have been deleted, or you were removed from it.")).toBeTruthy();
    expect(screen.queryByText('Trip')).toBeNull();
    expect(screen.queryByLabelText('Try again')).toBeNull();
    expect(cache.get(`capsule:${CAPSULE_ID}`)).toBeNull();
    await foreground();
    expect(screen.getByText('Trip')).toBeTruthy();
  });

  it('keeps the cached capsule after a failed load', async () => {
    mockAnswers.capsules = [ok(), OFFLINE];
    const first = await open();
    await waitFor(() => expect(screen.getByText('Trip')).toBeTruthy());
    await foreground();
    await first.unmount();
    await open();
    await waitFor(() => expect(screen.getByText('Trip')).toBeTruthy());
  });

  it('does not re-lock when a load from before the unlock lands after it', async () => {
    const slow = deferred();
    mockAnswers.capsules = [ok(), slow.promise, ok({ status: 'unlocked' })];
    await open();
    await waitFor(() => expect(screen.getByText(LOCKED_TEXT)).toBeTruthy());
    await foreground();
    await unlockLive();
    expect(screen.queryByText(LOCKED_TEXT)).toBeNull();
    await act(async () => { slow.resolve(ok()); });
    expect(screen.queryByText(LOCKED_TEXT)).toBeNull();
    expect(mockCalls.capsules).toBe(3);
  });

  it('survives the unlock arriving before the first load, photos included', async () => {
    const slowMedia = deferred();
    mockAnswers.capsules = [ok(), ok({ status: 'unlocked' })];
    mockAnswers.media = [slowMedia.promise, PHOTO];
    await open();
    await unlockLive();
    await waitFor(() => expect(cache.get<any[]>(`media:${CAPSULE_ID}`)).toHaveLength(1));
    await act(async () => { slowMedia.resolve(NONE); });
    await waitFor(() => expect(screen.getByTestId('capsule-thumb-0')).toBeTruthy());
    expect(screen.queryByText(LOCKED_TEXT)).toBeNull();
    expect(cache.get<any[]>(`media:${CAPSULE_ID}`)).toHaveLength(1);
  });
});
