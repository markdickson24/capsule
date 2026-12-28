import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import { sessionStore } from '../../lib/sessionStore';
import { useDestinations } from '../useDestinations';

// One resolver per capsule_members query, so a test can answer them out of order.
const mockRequests: ((v: any) => void)[] = [];

jest.mock('../../lib/supabase', () => {
  const mockChain: any = { then: (resolve: (v: any) => void) => mockRequests.push(resolve) };
  for (const m of ['select', 'eq', 'not', 'in']) mockChain[m] = () => mockChain;
  return {
    supabase: {
      from: () => mockChain,
      rpc: () => Promise.resolve({ data: 3, error: null }),
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    },
  };
});

const mockCapsule = (id: string) => ({
  id, title: id, status: 'active', owner_id: 'user-1', cover_key: null,
  unlock_at: '2099-01-04T12:00:00.000Z', unlock_mode: 'time', owner: { subscription_tier: 'free' },
});
const lake = mockCapsule('lake');
const ski = mockCapsule('ski');

const reply = (i: number, ...capsules: object[]) =>
  act(async () => { mockRequests[i]({ data: capsules.map(c => ({ capsules: c })), error: null }); });
const fail = (i: number) => act(async () => { mockRequests[i]({ data: null, error: new Error('offline') }); });

beforeEach(() => {
  sessionStore.set({ user: { id: 'user-1' } } as any);
  mockRequests.length = 0;
  return AsyncStorage.clear();
});

test('the newest reload wins', async () => {
  const onLoaded = jest.fn();
  const { result } = await renderHook(() => useDestinations(undefined, onLoaded));
  await act(async () => { result.current.reload(); result.current.reload(); });
  await reply(1, ski);
  await reply(0, lake);

  expect(result.current.capsules).toMatchObject([ski]);
  expect(onLoaded).toHaveBeenCalledTimes(1);
});

test('a failed load reports error', async () => {
  const { result } = await renderHook(() => useDestinations());
  await act(async () => { result.current.reload(); });
  await fail(0);

  expect(result.current.load).toBe('error');
});

test('a refresh keeps the known list, even if it fails', async () => {
  const { result } = await renderHook(() => useDestinations());
  await act(async () => { result.current.reload(); });
  await reply(0, lake);
  await act(async () => { result.current.reload(); });
  expect(result.current.load).toBe('ready');
  await fail(1);

  expect(result.current.load).toBe('ready');
  expect(result.current.capsules).toMatchObject([lake]);
});

test('each reload gets the full timeout', async () => {
  jest.useFakeTimers();
  const { result } = await renderHook(() => useDestinations());
  await act(async () => { result.current.reload(); });
  await act(async () => { jest.advanceTimersByTime(6000); });
  await act(async () => { result.current.reload(); });
  await act(async () => { jest.advanceTimersByTime(6000); });
  expect(result.current.load).toBe('loading');
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(result.current.load).toBe('error');
  jest.useRealTimers();
});

test('a target the known list lacks reloads from scratch', async () => {
  const { result, rerender } = await renderHook(
    ({ target }: { target?: string }) => useDestinations(target),
    { initialProps: {} as { target?: string } },
  );
  await act(async () => { result.current.reload(); });
  await reply(0, lake);
  // Just created: not in the list on screen.
  await rerender({ target: 'ski' });
  await act(async () => { result.current.reload(); });
  expect(result.current.load).toBe('loading');
  await reply(1, lake, ski);
  expect(result.current.load).toBe('ready');
});

test('a late answer replaces the saved list without choosing again', async () => {
  await AsyncStorage.setItem('destinations:v1:user-1', JSON.stringify([lake]));
  jest.useFakeTimers();
  const onLoaded = jest.fn();
  const { result } = await renderHook(() => useDestinations(undefined, onLoaded));
  await act(async () => { result.current.reload(); });
  await act(async () => { jest.advanceTimersByTime(8000); });
  expect(result.current.load).toBe('ready');
  expect(result.current.capsules).toMatchObject([lake]);
  await reply(0, lake, ski);

  expect(result.current.capsules).toHaveLength(2);
  expect(onLoaded).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});
