// What hangs off a new capsule: invites, cover and carried-in media.
import { initialDraft } from '../createFlow';
import { submitCapsule } from '../submitCapsule';

const mockInvited: string[] = [];
const mockEnqueue = jest.fn();
const mockUploadCover = jest.fn();

jest.mock('../supabase', () => ({
  supabase: {
    rpc: (name: string) => Promise.resolve({ data: name === 'create_capsule_with_owner' ? 'cap-1' : null, error: null }),
    from: () => ({ insert: (row: any) => { mockInvited.push(row.user_id); return Promise.resolve({ error: null }); } }),
    functions: { invoke: () => Promise.resolve({ error: null }) },
  },
}));
jest.mock('../sessionStore', () => ({ sessionStore: { get: () => ({ user: { id: 'me' } }) } }));
jest.mock('../uploadQueue', () => ({ uploadQueue: { enqueue: (...a: any[]) => mockEnqueue(...a) } }));
jest.mock('../capsuleCover', () => ({ uploadCover: (...a: any[]) => mockUploadCover(...a) }));
jest.mock('../groups', () => ({ getGroup: jest.fn(), getGroupMembers: jest.fn(), updateGroup: jest.fn() }));
jest.mock('../../../modules/expo-video-stitcher', () => ({ trimVideo: () => Promise.resolve('file:///short.mp4') }));

const friend = { id: 'f1', display_name: 'Ava', avatar_url: null } as any;
const draft = { ...initialDraft({ title: 'Trip' }, new Date()), coverUri: 'file:///c.jpg', invitees: [friend] };
const free = { isPro: false, entitlementsLoading: true, pendingMedia: null };

beforeEach(() => { mockInvited.length = 0; jest.clearAllMocks(); });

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
