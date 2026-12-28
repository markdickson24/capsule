// What the media insert carries for the capture time.
import { waitFor } from '@testing-library/react-native';
import { uploadQueue } from '../uploadQueue';

const mockInsert = jest.fn((_row: any) => Promise.resolve({ error: null }));

jest.mock('../supabase', () => ({
  getFreshAccessToken: () => Promise.resolve('token'),
  supabase: {
    from: () => ({ insert: (row: any) => mockInsert(row) }),
    storage: { from: () => ({ copy: () => Promise.resolve({ error: null }) }) },
  },
}));
// Jest has no crypto module, and tasks need distinct ids.
let mockId = 0;
jest.mock('../uuid', () => ({ randomUUID: () => `id-${++mockId}` }));
jest.mock('../sessionStore', () => ({ sessionStore: { get: () => ({ user: { id: 'me' } }) } }));
jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: () => Promise.resolve({ exists: true, size: 1 }),
  uploadAsync: () => Promise.resolve({ status: 200 }),
  FileSystemUploadType: { BINARY_CONTENT: 0 },
}));
jest.mock('../imageResize', () => ({
  resizeForUpload: (uri: string) => Promise.resolve(uri),
  makeGridThumbnail: (uri: string) => Promise.resolve({ uri, mimeType: 'image/jpeg' }),
}));
jest.mock('../toast', () => ({ toast: { show: jest.fn(), error: jest.fn() } }));
jest.mock('../../../modules/expo-video-stitcher', () => ({ compressVideo: jest.fn(), probeVideo: jest.fn() }));

async function inserted(count: number) {
  await waitFor(() => expect(mockInsert).toHaveBeenCalledTimes(count));
  return mockInsert.mock.calls.map(c => c[0]);
}

beforeEach(() => mockInsert.mockClear());

test('every capsule in a fan-out gets the same taken_at', async () => {
  const photo = { uri: 'file:///a.jpg', mediaType: 'photo' as const, takenAt: '2026-07-17T22:47:05.000Z' };
  uploadQueue.enqueue([{ capsuleId: 'c1', ...photo }, { capsuleId: 'c2', ...photo }]);
  expect((await inserted(2)).map(r => r.taken_at)).toEqual([photo.takenAt, photo.takenAt]);
});

test('no date, or a bad one, leaves the key out', async () => {
  uploadQueue.enqueue([
    { capsuleId: 'c1', uri: 'file:///b.jpg', mediaType: 'photo' },
    { capsuleId: 'c1', uri: 'file:///c.jpg', mediaType: 'photo', takenAt: '2999-01-01T00:00:00.000Z' },
  ]);
  for (const row of await inserted(2)) expect(row).not.toHaveProperty('taken_at');
});
