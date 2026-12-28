import { signOutThisDevice } from '../signOut';
import { sessionStore } from '../sessionStore';

const mockCalls: unknown[] = [];
let mockSession: { data: any; error: any };
let mockSignOutError: unknown = null;
let mockSignedOut = () => {};
jest.mock('../supabase', () => {
  const chain: any = {
    update: (v: unknown) => { mockCalls.push(['update', v]); return chain; },
    eq: (_c: string, id: string) => { mockCalls.push(['eq', id]); return chain; },
    setHeader: (...h: unknown[]) => { mockCalls.push(['header', ...h]); return Promise.resolve({ error: null }); },
  };
  return {
    supabase: {
      from: () => chain,
      auth: {
        getSession: async () => { mockSignedOut(); return mockSession; },
        signOut: async (o: unknown) => { mockCalls.push(['signOut', o]); return { error: mockSignOutError }; },
      },
    },
  };
});
jest.mock('../sentry', () => ({ reportError: jest.fn() }));

beforeEach(() => {
  mockCalls.length = 0;
  mockSignOutError = null;
  mockSignedOut = () => {};
  mockSession = { data: { session: { access_token: 'tok' } }, error: null };
  sessionStore.set({ user: { id: 'me' } } as any);
  sessionStore.consumeIntentionalSignOut();
});

it('signs out this device only, then clears its push token with the old access token', async () => {
  await expect(signOutThisDevice()).resolves.toBe(true);
  expect(mockCalls).toEqual([
    ['signOut', { scope: 'local' }],
    ['update', { push_token: null }],
    ['eq', 'me'],
    ['header', 'Authorization', 'Bearer tok'],
  ]);
});

it('leaves notifications alone when sign-out fails', async () => {
  mockSignOutError = new Error('Network request failed');
  await expect(signOutThisDevice()).resolves.toBe(false);
  expect(mockCalls).toEqual([['signOut', { scope: 'local' }]]);
  // A later forced sign-out must still say the session expired.
  expect(sessionStore.consumeIntentionalSignOut()).toBe(false);
});

it('stays signed in when an expired token cannot be refreshed offline', async () => {
  mockSession = { data: { session: null }, error: new Error('Network request failed') };
  await expect(signOutThisDevice()).resolves.toBe(false);
  expect(mockCalls).toEqual([]);
});

it('is done when the session turns out to be revoked', async () => {
  mockSession = { data: { session: null }, error: new Error('refresh_token_not_found') };
  mockSignedOut = () => sessionStore.set(null);
  await expect(signOutThisDevice()).resolves.toBe(true);
});
