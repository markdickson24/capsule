import { act, renderHook } from '@testing-library/react-native';
import { sessionStore } from '../../lib/sessionStore';
import { useAuth } from '../useAuth';

let mockAuth: (event: string, session: unknown) => void;
const mockGetSession = jest.fn();
jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => mockGetSession(),
      onAuthStateChange: (fn: any) => { mockAuth = fn; return { data: { subscription: { unsubscribe: () => {} } } }; },
    },
  },
}));
jest.mock('../../lib/blocks', () => ({ blockStore: { refresh: jest.fn(), clear: jest.fn() } }));
jest.mock('../../lib/uploadQueue', () => ({ uploadQueue: { reset: jest.fn() } }));
jest.mock('../../lib/sharedCovers', () => ({ resetSharedCovers: jest.fn() }));
jest.mock('../../../modules/expo-live-activity/widgetStore', () => ({ clearWidgetStore: () => Promise.resolve() }));
jest.mock('../useCachedFetch', () => ({ resetCachedFetchState: jest.fn() }));

const session = { user: { id: 'me' } } as any;
const answer = (s: unknown, error: unknown = null) => Promise.resolve({ data: { session: s }, error });
const offline = () => answer(null, new Error('Network request failed'));
const tick = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

beforeEach(() => {
  jest.useFakeTimers();
  mockGetSession.mockReset();
  sessionStore.set(null);
});
afterEach(() => { jest.useRealTimers(); });

it('does not show a signed-out app when the refresh fails', async () => {
  mockGetSession.mockImplementation(offline);
  const { result } = await renderHook(() => useAuth());
  await act(async () => { mockAuth('INITIAL_SESSION', null); });
  await tick(2000);
  expect(result.current).toMatchObject({ loading: true, sessionKnown: false, slow: false });
  await tick(4000);
  expect(result.current).toMatchObject({ loading: true, sessionKnown: false, slow: true });
});

it('keeps a refreshed session when getSession reports the earlier failure late', async () => {
  let resolve!: (v: unknown) => void;
  mockGetSession.mockReturnValue(new Promise(r => { resolve = r; }));
  const { result } = await renderHook(() => useAuth());
  await act(async () => { mockAuth('TOKEN_REFRESHED', session); });
  await act(async () => { resolve({ data: { session: null }, error: new Error('timeout') }); });
  expect(result.current.session).toBe(session);
});

it('knows straight away that nobody is signed in', async () => {
  mockGetSession.mockImplementation(() => answer(null));
  const { result } = await renderHook(() => useAuth());
  expect(result.current).toMatchObject({ session: null, loading: false, sessionKnown: true });
});

it('signs out on SIGNED_OUT', async () => {
  mockGetSession.mockImplementation(() => answer(session));
  const { result } = await renderHook(() => useAuth());
  await act(async () => { mockAuth('SIGNED_OUT', null); });
  expect(result.current).toMatchObject({ session: null, loading: false, sessionKnown: true });
});

it('shows sign-in on request without calling the user signed out, and takes a late session', async () => {
  mockGetSession.mockImplementation(offline);
  const { result } = await renderHook(() => useAuth());
  await tick(6000);
  await act(async () => { result.current.showSignIn(); });
  expect(result.current).toMatchObject({ loading: false, sessionKnown: false, session: null });
  await act(async () => { mockAuth('TOKEN_REFRESHED', session); });
  expect(result.current).toMatchObject({ session, sessionKnown: true });
});

it('retries once at a time and survives a rejection', async () => {
  mockGetSession.mockImplementation(offline);
  const { result } = await renderHook(() => useAuth());
  let reject!: (e: Error) => void;
  mockGetSession.mockReset().mockReturnValueOnce(new Promise((_, r) => { reject = r; }));
  await act(async () => {
    const first = result.current.retry();
    expect(result.current.retry()).toBe(first);
    reject(new Error('lock timeout'));
    await first;
  });
  expect(mockGetSession).toHaveBeenCalledTimes(1);
  expect(result.current.sessionKnown).toBe(false);
  mockGetSession.mockImplementation(() => answer(session));
  await act(() => result.current.retry());
  expect(result.current.session).toBe(session);
});
