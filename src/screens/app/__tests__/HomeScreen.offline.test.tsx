import React from 'react';
import { AppState } from 'react-native';
import { render, fireEvent, screen, act } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { resetCachedFetchState } from '../../../hooks/useCachedFetch';
import { consumeTourPending } from '../../../lib/tourStorage';
import HomeScreen from '../HomeScreen';

// Home with no signal: supabase-js resolves { error }, it doesn't throw.
const mockUserId = 'user-1';
let mockFail = false;
let mockRows: any[] = [];
let mockRowQueries = 0;
const mockPush: Record<string, (() => void) | undefined> = {};

jest.mock('expo-notifications', () => {
  const listen = (name: string) => (fn: () => void) => {
    mockPush[name] = fn;
    return { remove: () => { delete mockPush[name]; } };
  };
  return {
    addNotificationReceivedListener: listen('received'),
    addNotificationResponseReceivedListener: listen('response'),
  };
});

jest.mock('../../../lib/tourStorage', () => ({
  consumeTourPending: jest.fn(() => Promise.resolve(false)),
  tourSeen: jest.fn(() => Promise.resolve(true)),
  tourPending: jest.fn(() => Promise.resolve(false)),
  markTourSeen: jest.fn(() => Promise.resolve()),
  setTourPending: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    let invite = false;
    const chain: any = {
      is: (col: string) => { if (col === 'joined_at') invite = true; return chain; },
      then: (resolve: (v: any) => void) => {
        if (table === 'capsule_members' && !invite) mockRowQueries++;
        if (mockFail) { resolve({ data: null, error: { message: 'Network request failed' } }); return; }
        resolve({ data: table === 'capsule_members' && !invite ? mockRows : [], error: null });
      },
    };
    for (const m of ['select', 'eq', 'neq', 'in', 'not', 'or', 'order', 'limit']) chain[m] = () => chain;
    chain.single = chain.maybeSingle = () => ({ then: (r: any) => r({ data: null, error: null }) });
    return chain;
  }
  return {
    supabase: {
      from: (table: string) => mockBuilder(table),
      rpc: () => Promise.resolve({ data: 3, error: null }),
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
      storage: { from: () => ({ createSignedUrls: () => Promise.resolve({ data: [], error: null }) }) },
    },
  };
});

function row(id: string, unlockIn: number) {
  return {
    capsule_id: id, archived_at: null, role: 'owner',
    capsules: {
      id, owner_id: mockUserId, title: id, description: null, status: 'active',
      unlock_at: new Date(Date.now() + unlockIn).toISOString(), unlock_mode: 'time',
      contribution_start_at: null, contribution_lock_at: null,
      created_at: new Date(Date.now() - 1000_000).toISOString(),
      unlocked_at: null, owner_preview_locked: true,
      owner: { subscription_tier: 'free' }, capsule_members: [],
    },
  };
}

let appStateHandlers: ((s: any) => void)[] = [];
const foreground = () => act(async () => { appStateHandlers.forEach(h => h('active')); });

beforeEach(() => {
  cache.clear();
  resetCachedFetchState();
  sessionStore.set({ user: { id: mockUserId } } as any);
  mockFail = false;
  mockRows = [row('Wedding', 52 * 3600_000)];
  mockRowQueries = 0;
  appStateHandlers = [];
  jest.mocked(consumeTourPending).mockClear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_: any, h: any) => {
    appStateHandlers.push(h);
    return { remove: () => { appStateHandlers = appStateHandlers.filter(x => x !== h); } } as any;
  });
});

const show = () => render(<HomeScreen />, { wrapper: AllProviders });

test('a failed first load offers a retry, not "Make your first capsule", and caches nothing', async () => {
  mockFail = true;
  await show();
  expect(await screen.findByText('Couldn’t load your capsules')).toBeTruthy();
  expect(screen.queryByText('Make your first capsule')).toBeNull();
  expect(cache.get('capsules')).toBeNull();
  // The + menu still works from here.
  await fireEvent.press(screen.getByLabelText('Create'));
  expect(await screen.findByLabelText('New capsule')).toBeTruthy();

  mockFail = false;
  await fireEvent.press(screen.getByText('Try again'));
  expect(await screen.findByLabelText(/^Wedding, Locked/)).toBeTruthy();
  expect(screen.queryByText('Couldn’t load your capsules')).toBeNull();
});

test('a failed refresh keeps the list on screen', async () => {
  await show();
  await screen.findByLabelText(/^Wedding, Locked/);
  mockFail = true;
  const before = mockRowQueries;
  await foreground();
  expect(mockRowQueries).toBeGreaterThan(before);
  expect(screen.getByLabelText(/^Wedding, Locked/)).toBeTruthy();
  expect(screen.queryByText('Make your first capsule')).toBeNull();
});

test('a successful query with no capsules still shows the empty state', async () => {
  mockRows = [];
  await show();
  expect(await screen.findByText('Make your first capsule')).toBeTruthy();
  expect(screen.getByText('Create a group for recurring capsules')).toBeTruthy();
});

test('failed groups show a retry instead of the create prompt', async () => {
  cache.set('capsules', []);
  mockFail = true;
  await show();
  expect(await screen.findByText('Couldn’t load your groups')).toBeTruthy();
  expect(screen.queryByText('Create a group for recurring capsules')).toBeNull();
  mockFail = false;
  await fireEvent.press(screen.getByText('Try again'));
  expect(await screen.findByText('Create a group for recurring capsules')).toBeTruthy();
});

test('foreground, a received push and a tapped push invalidate notifications', async () => {
  const seen = jest.fn();
  const unsubscribe = cache.subscribe('notifications', seen);
  const view = await show();
  await screen.findByLabelText(/^Wedding, Locked/);

  await foreground();
  expect(seen).toHaveBeenCalledTimes(1);
  await act(async () => { mockPush.received?.(); });
  expect(seen).toHaveBeenCalledTimes(2);
  await act(async () => { mockPush.response?.(); });
  expect(seen).toHaveBeenCalledTimes(3);

  await view.unmount();
  expect(mockPush.received).toBeUndefined();
  expect(mockPush.response).toBeUndefined();
  unsubscribe();
});

test('a failed first load leaves the tour flag alone until capsules load', async () => {
  mockFail = true;
  await show();
  await screen.findByText('Couldn’t load your capsules');
  expect(consumeTourPending).not.toHaveBeenCalled();
  mockFail = false;
  await fireEvent.press(screen.getByText('Try again'));
  await screen.findByLabelText(/^Wedding, Locked/);
  expect(consumeTourPending).toHaveBeenCalledTimes(1);
});

test('the unlock poll carries on after a failed refresh', async () => {
  jest.useFakeTimers();
  try {
    mockRows = [row('Tonight', -1000)];
    await show();
    await act(async () => { await jest.advanceTimersByTimeAsync(100); });
    mockFail = true;
    const before = mockRowQueries;
    await act(async () => { await jest.advanceTimersByTimeAsync(15_100); });
    expect(mockRowQueries).toBe(before + 1);
    await act(async () => { await jest.advanceTimersByTimeAsync(15_100); });
    expect(mockRowQueries).toBe(before + 2);
  } finally {
    jest.useRealTimers();
  }
});

// They just created or joined their first capsule, and the refetch fails.
test('a failed refetch over an empty list is not "Make your first capsule"', async () => {
  mockRows = [];
  await show();
  await screen.findByText('Make your first capsule');
  mockFail = true;
  await act(async () => { cache.invalidate('capsules'); });
  expect(await screen.findByText('Couldn’t load your capsules')).toBeTruthy();
  expect(screen.queryByText('Make your first capsule')).toBeNull();
});
