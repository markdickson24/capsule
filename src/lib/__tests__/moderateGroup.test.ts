import { cache } from '../cache';
import { removeGroupPerson, removeGroupPhoto } from '../moderateGroup';
import { sessionStore } from '../sessionStore';
import { reportError } from '../sentry';

const mockLog: string[] = [];
const mockRpc = jest.fn();
const mockRemove = jest.fn();
const mockSign = jest.fn();
let mockMedia: any[] = [];
let mockMediaError: unknown = null;
const mockIn = jest.fn();

jest.mock('../supabase', () => ({
  supabase: {
    rpc: (...args: any[]) => { mockLog.push(`rpc ${args[0]}`); return mockRpc(...args); },
    from: (table: string) => {
      let range: [number, number] = [0, 999];
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        in: (...args: unknown[]) => { mockIn(...args); return chain; },
        range: (from: number, to: number) => { range = [from, to]; return chain; },
        then: (resolve: (v: unknown) => void) => resolve(table === 'capsules'
          ? { data: [{ id: 'c' }, { id: 'c2' }], error: null }
          : { data: mockMediaError ? null : mockMedia.slice(range[0], range[1] + 1), error: mockMediaError }),
      };
      return chain;
    },
    storage: {
      from: () => ({
        remove: (keys: string[]) => { mockLog.push(`remove ${keys.length}`); return mockRemove(keys); },
        createSignedUrls: (keys: string[]) => mockSign(keys),
      }),
    },
  },
}));
jest.mock('../sentry', () => ({ reportError: jest.fn() }));

const PHOTO = { id: 'm1', capsule_id: 'c', storage_key: 'c/a.jpg', alt_storage_key: 'c/b.jpg', thumbnail_key: 'c/t.jpg' };
const PHOTO_KEYS = ['media:c', 'signedUrls:c'];
const PERSON_KEYS = [...PHOTO_KEYS, 'capsule:c', 'group:g', 'group-members:g', 'group-capsules:g'];
const seed = (keys: string[]) => keys.forEach(k => cache.set(k, 1));
const cached = (keys: string[]) => keys.filter(k => cache.get(k) !== null);
const removedAll = async (keys: string[]) => ({ data: keys.map(name => ({ name })), error: null });

beforeEach(() => {
  jest.clearAllMocks();
  mockLog.length = 0;
  mockMedia = [];
  mockMediaError = null;
  cache.clear();
  sessionStore.set({ user: { id: 'me' } } as any);
  mockRpc.mockResolvedValue({ data: null, error: null });
  mockRemove.mockImplementation(removedAll);
});

test('a photo: all three files first, then the row, then the caches', async () => {
  seed(PHOTO_KEYS);
  expect(await removeGroupPhoto(PHOTO)).toBe(true);
  expect(mockRemove).toHaveBeenCalledWith(['c/a.jpg', 'c/b.jpg', 'c/t.jpg']);
  expect(mockLog).toEqual(['remove 3', 'rpc remove_group_photo']);
  expect(mockRpc).toHaveBeenCalledWith('remove_group_photo', { p_media_id: 'm1' });
  expect(cached(PHOTO_KEYS)).toEqual([]);
});

test('a storage error keeps the row', async () => {
  seed(PHOTO_KEYS);
  mockRemove.mockResolvedValue({ data: null, error: { message: 'offline' } });
  expect(await removeGroupPhoto(PHOTO)).toBe(false);
  expect(mockRpc).not.toHaveBeenCalled();
  expect(cached(PHOTO_KEYS)).toEqual(PHOTO_KEYS);
  expect(reportError).toHaveBeenCalled();
});

test('a delete a policy silently blocked keeps the row: the file still signs', async () => {
  mockRemove.mockResolvedValue({ data: [], error: null });
  mockSign.mockResolvedValue({ data: [{ signedUrl: 'https://x/a' }, { signedUrl: null }, { signedUrl: null }], error: null });
  expect(await removeGroupPhoto(PHOTO)).toBe(false);
  expect(mockRpc).not.toHaveBeenCalled();
});

test('a retry after the files went already still finishes', async () => {
  mockRemove.mockResolvedValue({ data: [], error: null });
  mockSign.mockResolvedValue({ data: PHOTO_KEYS.map(() => ({ signedUrl: null, error: 'Object not found' })), error: null });
  expect(await removeGroupPhoto(PHOTO)).toBe(true);
  expect(mockRpc).toHaveBeenCalled();
});

test('not being able to check counts as not deleted', async () => {
  mockRemove.mockResolvedValue({ data: [], error: null });
  mockSign.mockResolvedValue({ data: null, error: { message: 'offline' } });
  expect(await removeGroupPhoto(PHOTO)).toBe(false);
  expect(mockRpc).not.toHaveBeenCalled();
});

test('a refused removal is an error', async () => {
  mockRpc.mockResolvedValue({ data: null, error: { message: 'NOT_ALLOWED' } });
  expect(await removeGroupPhoto(PHOTO)).toBe(false);
});

test('a person: every one of their files, 100 a call, then the function', async () => {
  mockMedia = Array.from({ length: 1100 }, (_, i) => ({ storage_key: `c/${i}.jpg`, alt_storage_key: null, thumbnail_key: `c/${i}_t.jpg` }));
  seed(PERSON_KEYS);
  expect(await removeGroupPerson('g', 'c', 'them')).toBe(true);
  expect(mockLog).toEqual([...Array(22).fill('remove 100'), 'rpc remove_group_person']);
  // Both collecting capsules, as the function deletes from both.
  expect(mockIn).toHaveBeenCalledWith('capsule_id', ['c', 'c2']);
  expect(mockRpc).toHaveBeenCalledWith('remove_group_person', { p_group_id: 'g', p_user_id: 'them' });
  expect(cached(PERSON_KEYS)).toEqual([]);
});

test('a person whose files could not be listed stays', async () => {
  mockMediaError = { message: 'offline' };
  expect(await removeGroupPerson('g', 'c', 'them')).toBe(false);
  expect(mockRpc).not.toHaveBeenCalled();
});

test('someone with no photos is removed without touching storage', async () => {
  expect(await removeGroupPerson('g', 'c', 'them')).toBe(true);
  expect(mockRemove).not.toHaveBeenCalled();
});
