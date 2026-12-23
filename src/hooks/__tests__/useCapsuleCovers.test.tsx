import { act, renderHook } from '@testing-library/react-native';
import { useCapsuleCovers } from '../useCapsuleCovers';
import { signCovers, fetchPhotoCovers } from '../../lib/capsuleCover';
import type { CoverSource } from '../../lib/coverChoice';

jest.mock('../../lib/capsuleCover', () => ({ signCovers: jest.fn(), fetchPhotoCovers: jest.fn() }));
// useBlockedUsers reaches the client through blockStore; signed out, it never queries.
jest.mock('../../lib/supabase', () => ({ supabase: {} }));
// The real one starts an interval on import, which keeps jest from exiting.
jest.mock('../../lib/sentry', () => ({ reportError: jest.fn() }));

const sign = signCovers as jest.Mock;
const fetchPhotos = fetchPhotoCovers as jest.Mock;
const cover = (key: string) => ({ url: `https://signed/${key}`, cacheKey: key });
const row = (id: string, over: Partial<CoverSource> = {}): CoverSource => ({
  id, owner_id: 'u1', cover_key: null, status: 'active', ...over,
});
const hook = (rows: CoverSource[]) =>
  renderHook((p: { rows: CoverSource[] }) => useCapsuleCovers(p.rows), { initialProps: { rows } });

describe('useCapsuleCovers', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    sign.mockReset().mockImplementation(async (keys: string[]) => new Map(keys.map(k => [k, cover(k)])));
    fetchPhotos.mockReset().mockResolvedValue({});
  });
  afterEach(() => jest.useRealTimers());

  it('requests nothing for an empty list', async () => {
    const { result } = await hook([]);
    expect(result.current).toEqual({});
    expect(sign).not.toHaveBeenCalled();
    expect(fetchPhotos).not.toHaveBeenCalled();
  });

  it('asks for photos only for opened capsules without an owner cover', async () => {
    fetchPhotos.mockResolvedValue({ opened: cover('photo') });
    const { result } = await hook([
      row('locked'),
      row('covered', { status: 'unlocked', cover_key: 'k' }),
      row('opened', { status: 'unlocked' }),
    ]);
    expect(sign.mock.calls).toEqual([[['k']]]);
    expect(fetchPhotos.mock.calls).toEqual([[['opened']]]);
    expect(result.current).toEqual({ covered: cover('k'), opened: cover('photo') });
  });

  it('does not refetch for an equal new array, but does after 50 minutes', async () => {
    const rows = () => [row('a', { cover_key: 'k' }), row('b', { status: 'unlocked' })];
    const { rerender } = await hook(rows());
    await rerender({ rows: rows() });
    expect(sign).toHaveBeenCalledTimes(1);
    expect(fetchPhotos).toHaveBeenCalledTimes(1);

    await act(async () => { jest.advanceTimersByTime(51 * 60 * 1000); });
    expect(sign).toHaveBeenCalledTimes(2);
    expect(fetchPhotos).toHaveBeenCalledTimes(2);
  });

  it('ignores a result that lands after the inputs changed', async () => {
    let finish!: (v: unknown) => void;
    fetchPhotos
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValue({ b: cover('new') });
    const { result, rerender } = await hook([row('a', { status: 'unlocked' })]);
    await rerender({ rows: [row('b', { status: 'unlocked' })] });
    await act(async () => { finish({ a: cover('old'), b: cover('old') }); });
    expect(result.current).toEqual({ b: cover('new') });
  });
});
