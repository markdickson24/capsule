import { act, renderHook } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { sessionStore } from '../../lib/sessionStore';
import { pendingJoinStash } from '../../lib/pendingJoinStash';
import { useDeepLinks } from '../useDeepLinks';
import { useAuth } from '../useAuth';
import { joinCapsuleConfirm } from '../../components/JoinCapsuleConfirm';
import { joinGroupConfirm } from '../../components/JoinGroupConfirm';

jest.mock('../../lib/navigationRef', () => ({ navigationRef: { isReady: () => true, navigate: jest.fn() } }));
jest.mock('../../components/JoinCapsuleConfirm', () => ({ joinCapsuleConfirm: { request: jest.fn() } }));
jest.mock('../../components/JoinGroupConfirm', () => ({ joinGroupConfirm: { request: jest.fn() } }));
let mockAuth: (event: string, session: unknown) => void;
jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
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

async function tapWhileSignedOut(url: string) {
  let listener: (e: { url: string }) => void = () => {};
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
  jest.spyOn(Linking, 'addEventListener').mockImplementation(((_: string, fn: any) => { listener = fn; return { remove() {} }; }) as any);
  const hook = await renderHook((s: any) => useDeepLinks(s), { initialProps: null });
  await act(async () => { listener({ url }); });
  return { signIn: async () => { sessionStore.set(session); await act(async () => { await hook.rerender(session); }); }, tap: listener };
}

beforeEach(() => {
  jest.clearAllMocks();
  pendingJoinStash.clear();
  sessionStore.set(null as any);
});

it('holds a group link until sign-in, then only opens the sheet', async () => {
  const app = await tapWhileSignedOut('capsule://group/Owen');
  expect(joinGroupConfirm.request).not.toHaveBeenCalled();
  await app.signIn();
  expect(joinGroupConfirm.request).toHaveBeenCalledWith('owen');
  expect(pendingJoinStash.get()).toBeNull();
});

it('keeps the later of a capsule and a group link', async () => {
  const app = await tapWhileSignedOut('capsule://group/owen');
  await act(async () => { app.tap({ url: 'capsule://join/cap-1' }); });
  await app.signIn();
  expect(joinCapsuleConfirm.request).toHaveBeenCalledWith('cap-1');
  expect(joinGroupConfirm.request).not.toHaveBeenCalled();
});

it('forgets a stashed link on sign-out', async () => {
  await renderHook(() => useAuth());
  pendingJoinStash.set({ kind: 'group', code: 'owen' });
  await act(async () => { mockAuth('SIGNED_OUT', null); });
  expect(pendingJoinStash.get()).toBeNull();
});
