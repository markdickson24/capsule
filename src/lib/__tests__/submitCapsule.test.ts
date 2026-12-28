// What hangs off a new capsule: invites, cover and carried-in media.
import { initialDraft } from '../createFlow';
import { submitCapsule, type LostAttemptRef } from '../submitCapsule';

const mockInvited: string[] = [];
const mockEnqueue = jest.fn();
const mockUploadCover = jest.fn();
const mockRpc = jest.fn();
const mockInvoke = jest.fn();
const mockMembers = jest.fn();
const mockToastError = jest.fn();
const mockFilters: any[][] = [];
/** The free pre-check's count, and what the lost-capsule lookup finds. */
let mockCount = 0;
let mockFound: { data: any; error: any };
let mockUser = 'me';
/** `refuses`: today's server, where one person too many loses the whole batch. */
let mockServer: { cap: number; refuses: boolean; blocked?: string };
const mockInserts: number[] = [];

jest.mock('../supabase', () => ({
  supabase: {
    rpc: (...a: any[]) => mockRpc(...a),
    from: () => {
      let counting = false;
      let members = false;
      const chain: any = {
        insert: (rows: any) => {
          const ids = [rows].flat().map((r: any) => r.user_id);
          mockInserts.push(ids.length);
          const room = mockServer.cap - 1 - mockInvited.length;
          if (mockServer.refuses && ids.length > room) {
            return Promise.resolve({ error: { message: 'MEMBER_LIMIT_REACHED', code: 'P0001' } });
          }
          mockInvited.push(...ids.filter((id: string) => id !== mockServer.blocked).slice(0, room));
          return Promise.resolve({ error: null });
        },
        select: (cols: string, o?: any) => { counting = !!o?.head; members = cols === 'user_id'; return chain; },
        then: (resolve: (v: any) => void) => resolve(
          members ? { data: ['me', ...mockInvited].map(user_id => ({ user_id })), error: null }
          : counting ? { count: mockCount, error: null } : mockFound),
      };
      for (const m of ['eq', 'neq', 'gte', 'order', 'limit']) {
        chain[m] = (...a: any[]) => { mockFilters.push([m, ...a]); return chain; };
      }
      return chain;
    },
    functions: { invoke: (...a: any[]) => mockInvoke(...a) },
  },
}));
jest.mock('../sessionStore', () => ({ sessionStore: { get: () => ({ user: { id: mockUser } }) } }));
jest.mock('../toast', () => ({ toast: { error: (...a: any[]) => mockToastError(...a), show: jest.fn() } }));
jest.mock('../uploadQueue', () => ({ uploadQueue: { enqueue: (...a: any[]) => mockEnqueue(...a) } }));
jest.mock('../capsuleCover', () => ({ uploadCover: (...a: any[]) => mockUploadCover(...a) }));
jest.mock('../groups', () => ({ getGroup: jest.fn(), getGroupMembers: (...a: any[]) => mockMembers(...a), updateGroup: jest.fn() }));
jest.mock('../../../modules/expo-video-stitcher', () => ({ trimVideo: () => Promise.resolve('file:///short.mp4') }));

const friend = { id: 'f1', display_name: 'Ava', avatar_url: null } as any;
const draft = { ...initialDraft({ title: 'Trip' }, new Date()), coverUri: 'file:///c.jpg', invitees: [friend] };
const free = { isPro: false, entitlementsLoading: true, pendingMedia: null };

const tick = () => new Promise(resolve => setImmediate(resolve));
const ok = (name: string) => Promise.resolve({ data: name === 'create_capsule_with_owner' ? 'cap-1' : null, error: null });

beforeEach(() => {
  mockInvited.length = 0;
  mockFilters.length = 0;
  mockInserts.length = 0;
  mockServer = { cap: 50, refuses: false };
  jest.clearAllMocks();
  mockCount = 0;
  mockFound = { data: [], error: null };
  mockUser = 'me';
  mockRpc.mockReset().mockImplementation(ok);
  mockInvoke.mockReset().mockResolvedValue({ error: null });
  mockMembers.mockReset().mockResolvedValue([{ user_id: 'me' }, { user_id: 'a' }, { user_id: 'b' }]);
});

test('invites go out while the cover is still uploading', async () => {
  let finish = (_: { key: string }) => {};
  mockUploadCover.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const result = submitCapsule(draft, free);
  await new Promise(resolve => setImmediate(resolve));
  expect(mockUploadCover).toHaveBeenCalled();
  expect(mockInvited).toEqual(['f1']);
  finish({ key: 'k' });
  expect(await result).toEqual({ ok: true, capsuleId: 'cap-1', invited: [friend], coverKey: 'k' });
});

test('a failed cover still leaves the capsule made and the invites sent', async () => {
  mockUploadCover.mockRejectedValue(new Error('offline'));
  expect(await submitCapsule(draft, free)).toEqual({ ok: true, capsuleId: 'cap-1', invited: [friend], coverKey: null });
});

test('carried-in media keeps its file type', async () => {
  await submitCapsule({ ...draft, coverUri: null, invitees: [] }, {
    ...free,
    pendingMedia: [
      { uri: 'file:///a.png', mediaType: 'photo', mimeType: 'image/png' },
      { uri: 'file:///long.mov', mediaType: 'video', mimeType: 'video/quicktime', durationMs: 500_000 },
    ],
  });
  expect(mockEnqueue.mock.calls[0][0]).toMatchObject([
    { uri: 'file:///a.png', mimeType: 'image/png' },
    { uri: 'file:///short.mp4', mimeType: 'video/mp4' },
  ]);
});

test('media for a capsule that has not started waits for its start date', async () => {
  const startAt = new Date(Date.now() + 86_400_000);
  await submitCapsule({ ...draft, startAt, coverUri: null, invitees: [] }, {
    ...free, pendingMedia: [{ uri: 'file:///a.jpg', mediaType: 'photo' }],
  });
  expect(mockEnqueue).toHaveBeenCalledWith([expect.objectContaining({ notBefore: startAt.getTime() })], { orMemory: true });
});

const photo = { uri: 'file:///a.jpg', mediaType: 'photo' as const, mimeType: 'image/jpeg' };
const grouped = { ...draft, coverUri: null, invitees: [], group: { id: 'g1', name: 'Us' } };

test('group pushes hold nothing up', async () => {
  // Up to 199 of them, one at a time.
  mockInvoke.mockReturnValue(new Promise(() => {}));
  expect(await submitCapsule(grouped, { ...free, pendingMedia: [photo] })).toMatchObject({ ok: true, capsuleId: 'cap-1' });
  expect(mockEnqueue).toHaveBeenCalled();
  expect(mockInvited).toEqual(['a', 'b']);
  expect(mockInvoke).toHaveBeenCalledTimes(1);
});

const pushed = () => mockInvoke.mock.calls.map(c => c[1].body.inviteeId);
const groupOf = (n: number) => mockMembers.mockResolvedValue(
  [{ user_id: 'me' }, ...Array.from({ length: n - 1 }, (_, i) => ({ user_id: `m${i}` }))]);

test.each([
  ['a server that fills to the cap', false, [14]],
  ['a server that refuses the batch', true, [14, 9]],
])('a group of 15 fills a free capsule, on %s', async (_, refuses, inserts) => {
  mockServer = { cap: 10, refuses };
  groupOf(15);
  await submitCapsule(grouped, free);
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(mockInserts).toEqual(inserts);
  expect(mockInvited).toHaveLength(9);
  expect(pushed()).toEqual(mockInvited);
  expect(mockToastError).toHaveBeenCalledWith("This capsule is full. 5 people from the group didn't fit.");
});

test('a group of 60 fills a Pro capsule on a server that refuses the batch', async () => {
  mockServer = { cap: 50, refuses: true };
  groupOf(60);
  await submitCapsule(grouped, free);
  expect(mockInserts).toEqual([59, 49]);
  expect(mockToastError).toHaveBeenCalledWith("This capsule is full. 10 people from the group didn't fit.");
});

test('someone left out because of a block is not mentioned', async () => {
  mockServer = { cap: 50, refuses: false, blocked: 'a' };
  await submitCapsule(grouped, free);
  await tick();
  expect(pushed()).toEqual(['b']);
  expect(mockToastError).not.toHaveBeenCalled();
});

test('failed group pushes are still reported', async () => {
  mockInvoke.mockRejectedValue(new Error('offline'));
  await submitCapsule(grouped, free);
  await tick();
  expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining("Couldn't notify the group"));
});

test('signing out stops the group pushes, quietly', async () => {
  let finish = () => {};
  mockInvoke.mockReturnValue(new Promise(resolve => { finish = () => resolve({ error: new Error('401') }); }));
  await submitCapsule(grouped, free);
  mockUser = 'someone-else';
  finish();
  await tick();
  expect(mockInvoke).toHaveBeenCalledTimes(1);
  expect(mockToastError).not.toHaveBeenCalled();
});

// The network dropped after the server made the capsule, before the reply.
const lostReply = { data: null, error: { message: 'TypeError: Network request failed', code: '' } };
const plain = { ...draft, coverUri: null };
const paid = { isPro: false, entitlementsLoading: false, pendingMedia: null };
const creates = () => mockRpc.mock.calls.filter(c => c[0] === 'create_capsule_with_owner');

async function loseReply(d = plain, how: 'returned' | 'thrown' = 'returned') {
  const lost: LostAttemptRef = { current: null };
  if (how === 'thrown') mockRpc.mockRejectedValueOnce(new TypeError('Network request failed'));
  else mockRpc.mockResolvedValueOnce(lostReply);
  expect(await submitCapsule(d, { ...paid, lost })).toMatchObject({ ok: false, reason: 'error' });
  mockFound = { data: [{ id: 'cap-lost' }], error: null };
  return lost;
}

test.each(['returned', 'thrown'] as const)('a retry adopts the capsule whose reply was lost (%s)', async how => {
  const lost = await loseReply(plain, how);
  expect(await submitCapsule(plain, { ...paid, lost })).toEqual({ ok: true, capsuleId: 'cap-lost', invited: [friend], coverKey: null });
  expect(creates()).toHaveLength(1);
  expect(mockFilters).toEqual(expect.arrayContaining([
    ['eq', 'owner_id', 'me'],
    ['eq', 'title', 'Trip'],
    ['eq', 'unlock_at', plain.unlockAt.toISOString()],
  ]));
  expect(lost.current).toBeNull();
});

test('a third capsule that did get made is adopted, not paywalled', async () => {
  const lost = await loseReply();
  mockCount = 3;
  expect(await submitCapsule(plain, { ...paid, lost })).toMatchObject({ ok: true, capsuleId: 'cap-lost' });
});

test('a Together retry looks for the first placeholder date', async () => {
  const together = { ...plain, unlockMode: 'proximity' as const };
  jest.useFakeTimers({ advanceTimers: true });
  try {
    const lost = await loseReply(together);
    jest.setSystemTime(Date.now() + 60_000);
    expect(await submitCapsule(together, { ...paid, lost })).toMatchObject({ capsuleId: 'cap-lost' });
    expect(mockFilters).toContainEqual(['eq', 'unlock_at', creates()[0][1].p_unlock_at]);
  } finally {
    jest.useRealTimers();
  }
});

test('a changed draft makes its own capsule', async () => {
  const lost = await loseReply();
  expect(await submitCapsule({ ...plain, note: 'new' }, { ...paid, lost })).toMatchObject({ capsuleId: 'cap-1' });
  expect(creates()).toHaveLength(2);
});

test('another account never adopts it', async () => {
  const lost = await loseReply();
  mockUser = 'someone-else';
  expect(await submitCapsule(plain, { ...paid, lost })).toMatchObject({ capsuleId: 'cap-1' });
});

test('nothing found means create', async () => {
  const lost = await loseReply();
  mockFound = { data: [], error: null };
  expect(await submitCapsule(plain, { ...paid, lost })).toMatchObject({ capsuleId: 'cap-1' });
});

test('a failed lookup creates nothing, and the next retry still looks', async () => {
  const lost = await loseReply();
  mockFound = { data: null, error: { message: 'offline', code: '' } };
  expect(await submitCapsule(plain, { ...paid, lost })).toMatchObject({ ok: false, reason: 'error' });
  expect(creates()).toHaveLength(1);
  mockFound = { data: [{ id: 'cap-lost' }], error: null };
  expect(await submitCapsule(plain, { ...paid, lost })).toMatchObject({ capsuleId: 'cap-lost' });
});

test('a definite refusal leaves nothing to look for', async () => {
  const lost: LostAttemptRef = { current: null };
  mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'timeout', code: '57014' } });
  await submitCapsule(plain, { ...paid, lost });
  expect(lost.current).toBeNull();
  mockFound = { data: [{ id: 'cap-other' }], error: null };
  expect(await submitCapsule(plain, { ...paid, lost })).toMatchObject({ capsuleId: 'cap-1' });
});
