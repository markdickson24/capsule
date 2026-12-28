import { capsuleQuery, signForExport, signMedia } from '../capsuleFetch';

let mockPage: (from: number, to: number) => { data: any[] | null; error: unknown };
const mockOrders: unknown[] = [];
const mockSign = jest.fn();

jest.mock('../supabase', () => ({
  supabase: {
    from: () => {
      let range: [number, number] = [0, 999];
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        order: (column: string, opts: unknown) => { mockOrders.push([column, opts]); return chain; },
        range: (from: number, to: number) => { range = [from, to]; return chain; },
        then: (resolve: (v: unknown) => void) => resolve(mockPage(...range)),
      };
      return chain;
    },
    storage: { from: () => ({ createSignedUrls: (...args: unknown[]) => mockSign(...args) }) },
  },
}));
jest.mock('../sentry', () => ({ reportError: jest.fn() }));
jest.mock('../awardsData', () => ({ fetchAwardsData: jest.fn() }));

const rows = Array.from({ length: 2300 }, (_, i) => ({ id: `m${i}` }));

test('all 2,300 of 2,300 rows come back, in a stable order', async () => {
  mockPage = (from, to) => ({ data: rows.slice(from, to + 1), error: null });
  const { data, error } = await capsuleQuery('media', 'c', true);
  expect(error).toBeNull();
  expect(data).toEqual(rows);
  expect(mockOrders.slice(0, 2)).toEqual([['uploaded_at', { ascending: false }], ['id', { ascending: false }]]);
});

test('a failed later page fails the whole list', async () => {
  mockPage = (from, to) => (from === 0
    ? { data: rows.slice(from, to + 1), error: null }
    : { data: null, error: { message: 'boom' } });
  expect(await capsuleQuery('media', 'c', true)).toEqual({ data: null, error: { message: 'boom' } });
});

test('a row pushed onto the next page by a new upload is listed once', async () => {
  mockPage = from => ({ data: from === 0 ? rows.slice(0, 1000) : rows.slice(999, 1200), error: null });
  const { data } = await capsuleQuery('media', 'c', true);
  expect(data).toEqual(rows.slice(0, 1200));
});

test('keys are signed 500 at a time, and one failed chunk loses only itself', async () => {
  const keys = Array.from({ length: 1200 }, (_, i) => `c/${i}.jpg`);
  mockSign.mockImplementation(async (part: string[]) => (part[0] === 'c/500.jpg'
    ? { data: null, error: { message: 'boom' } }
    : { data: part.map(k => ({ signedUrl: `https://x/${k}` })), error: null }));
  const map = await signMedia(keys);
  expect(mockSign.mock.calls.map(c => c[0].length)).toEqual([500, 500, 200]);
  expect(Object.keys(map)).toHaveLength(700);
  expect(map['c/0.jpg']).toBe('https://x/c/0.jpg');
  expect(map['c/1199.jpg']).toBe('https://x/c/1199.jpg');
  expect(map['c/500.jpg']).toBeUndefined();
});

test('export links are matched by position, and a key with no link is left out', async () => {
  mockSign.mockReset().mockResolvedValue({ data: [{ signedUrl: 'u1' }, { signedUrl: null }, { signedUrl: 'u3' }], error: null });
  expect(await signForExport(['a', 'b', 'c'])).toEqual({ a: 'u1', c: 'u3' });
  expect(mockSign).toHaveBeenCalledWith(['a', 'b', 'c'], 3600);
});

test('a failed export signing request throws rather than looking like missing files', async () => {
  mockSign.mockReset().mockResolvedValue({ data: null, error: new Error('boom') });
  await expect(signForExport(['a'])).rejects.toThrow('boom');
});
