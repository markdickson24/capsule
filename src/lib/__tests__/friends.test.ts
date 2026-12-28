import { sessionStore } from '../sessionStore';
import {
  sendFriendRequest, acceptFriendRequest, declineFriendRequest, cancelFriendRequest,
} from '../friends';

// Regression tests: the friend buttons claimed success for writes that changed
// nothing, and declining an already-accepted request unfriended the person.

type Call = { op: string; payload?: unknown; filters: [string, string][]; returning?: string };
const mockCalls: Call[] = [];
const mockReplies: any[] = [];

jest.mock('../supabase', () => ({
  supabase: {
    from: () => {
      const call: any = { op: 'select', filters: [] };
      const write = (op: string) => (payload?: unknown) => { call.op = op; call.payload = payload; return chain; };
      const chain: any = {
        select: (cols: string) => { if (call.op !== 'select') call.returning = cols; return chain; },
        insert: write('insert'),
        update: write('update'),
        delete: write('delete'),
        eq: (col: string, v: string) => { call.filters.push([col, v]); return chain; },
        or: (f: string) => { call.filters.push(['or', f]); return chain; },
        maybeSingle: () => chain,
        then: (resolve: any, reject: any) => {
          mockCalls.push(call);
          return Promise.resolve(mockReplies.shift()).then(resolve, reject);
        },
      };
      return chain;
    },
  },
}));

const ok = (data: unknown = null) => ({ data, error: null });
const row = (requester: string, status: string) =>
  ok({ requester_id: requester, addressee_id: requester === 'me' ? 'them' : 'me', status });
const offline = { data: null, error: { message: 'offline' } };
const theirs: [string, string][] = [['requester_id', 'them'], ['addressee_id', 'me'], ['status', 'pending']];
const mine: [string, string][] = [['requester_id', 'me'], ['addressee_id', 'them'], ['status', 'pending']];

beforeEach(() => {
  mockCalls.length = 0;
  mockReplies.length = 0;
  sessionStore.set({ user: { id: 'me' } } as any);
});

test('send inserts only the three columns the server allows', async () => {
  mockReplies.push(ok());
  expect(await sendFriendRequest('them')).toEqual({});
  expect(mockCalls[0].payload).toEqual({ requester_id: 'me', addressee_id: 'them', status: 'pending' });
});

test.each([
  ['me', 'outgoing'],
  ['them', 'incoming'],
])('send on an existing pair requested by %s reports %s', async (requester, status) => {
  mockReplies.push({ error: { code: '23505' } }, row(requester, 'pending'));
  expect(await sendFriendRequest('them')).toEqual({ status });
});

test('send on a pair that vanished again, or an unreadable one, is an error', async () => {
  mockReplies.push({ error: { code: '23505' } }, ok(null));
  expect((await sendFriendRequest('them')).error).toBeTruthy();
  mockReplies.push({ error: { code: '23505' } }, offline);
  expect((await sendFriendRequest('them')).error).toBeTruthy();
});

test('accept updates only the status', async () => {
  mockReplies.push(ok([{ id: 'f' }]));
  expect(await acceptFriendRequest('them')).toEqual({});
  expect(mockCalls).toEqual([{ op: 'update', payload: { status: 'accepted' }, filters: theirs, returning: 'id' }]);
});

test('accept that changed no row says where the pair stands', async () => {
  mockReplies.push(ok([]), ok(null));
  expect(await acceptFriendRequest('them')).toEqual({ status: 'none' });
  mockReplies.push(ok([]), row('them', 'accepted'));
  expect(await acceptFriendRequest('them')).toEqual({ status: 'friends' });
  mockReplies.push(ok([]), offline);
  expect((await acceptFriendRequest('them')).error).toBeTruthy();
});

test.each([
  ['decline', declineFriendRequest, theirs],
  ['cancel', cancelFriendRequest, mine],
])('%s deletes only the pending request, never a friendship', async (_name, run, filters) => {
  mockReplies.push(ok([{ id: 'f' }]));
  expect(await run('them')).toEqual({});
  expect(mockCalls).toEqual([{ op: 'delete', payload: undefined, filters, returning: 'id' }]);

  mockReplies.push(ok([]), row('them', 'accepted'));
  expect(await run('them')).toEqual({ status: 'friends' });
  mockReplies.push(ok([]), offline);
  expect((await run('them')).error).toBeTruthy();
  mockReplies.push(offline);
  expect((await run('them')).error).toBeTruthy();
});
