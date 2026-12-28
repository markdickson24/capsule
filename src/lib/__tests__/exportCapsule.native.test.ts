import { exportCapsule } from '../exportCapsule.native';

const mockDisk = new Set<string>();
const mockZipped: string[][] = [];
const mockDownload = jest.fn();

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: jest.fn(async () => {}),
  downloadAsync: (url: string, dest: string) => mockDownload(url, dest),
  deleteAsync: jest.fn(async (path: string) => {
    for (const f of [...mockDisk]) if (f === path || (path.endsWith('/') && f.startsWith(path))) mockDisk.delete(f);
  }),
}));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => {}) }));
jest.mock('react-native-zip-archive', () => ({
  zip: jest.fn(async (from: string, to: string) => {
    mockZipped.push([...mockDisk].filter(f => f.startsWith(from) || f === to).map(f => f.replace(from, '')));
    return to;
  }),
}));

test("an error body never reaches the zip, and an older zip of the same name is gone first", async () => {
  mockDisk.add('file:///cache/Trip.zip');
  mockDownload.mockImplementation(async (url: string, dest: string) => {
    mockDisk.add(dest); // the native module writes the body whatever the status
    return { status: url === 'gone' ? 404 : 200 };
  });
  const result = await exportCapsule({
    title: 'Trip',
    files: [{ key: 'a', filename: '001.jpg' }, { key: 'gone', filename: '002.jpg' }],
    sign: async keys => Object.fromEntries(keys.map(k => [k, k])),
  });
  expect(result).toEqual({ missing: 1 });
  expect(mockZipped).toEqual([['001.jpg']]);
});
