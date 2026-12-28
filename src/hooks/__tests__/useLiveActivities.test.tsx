import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { endCapsuleLiveActivity, useLiveActivities } from '../useLiveActivities';
import * as native from '../../../modules/expo-live-activity';
import { reportError } from '../../lib/sentry';

jest.mock('../../../modules/expo-live-activity', () => ({
  isLiveActivitySupported: () => true,
  startLiveActivity: jest.fn(async () => 'activity'),
  updateLiveActivity: jest.fn(async () => {}),
  endLiveActivity: jest.fn(async () => {}),
  listActiveLiveActivities: jest.fn(async () => ['old']),
}));
jest.mock('../../lib/sharedCovers', () => ({ sharedOwnerCover: jest.fn(async () => null) }));
jest.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ accentColor: '#FC6A5B' }) }));
jest.mock('../../lib/sentry', () => ({ reportError: jest.fn() }));
jest.mock('../../lib/uploadQueue', () => ({
  uploadQueue: { getTasks: () => [], subscribe: () => () => {} },
}));

// One per request, so a test can hold any of them pending. Read lazily: the
// factory below runs before these are initialised.
const mockList = jest.fn();
const mockRpc = jest.fn();
const mockMemberCount = jest.fn();

jest.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => {
      // The capsule list and the member count share capsule_members; only the
      // count selects with `head: true`.
      let isCount = false;
      const builder: any = {
        select: (_columns: string, options?: { head?: boolean }) => { isCount = !!options?.head; return builder; },
        eq: () => builder,
        not: () => builder,
        is: () => builder,
        then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
          (isCount ? mockMemberCount() : mockList()).then(resolve, reject),
      };
      return builder;
    },
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

const row = {
  live_activity_override: null,
  role: 'owner',
  capsules: {
    id: 'c1', title: 'Trip', status: 'active', created_at: '2026-01-01T00:00:00Z',
    contribution_start_at: null, contribution_lock_at: null, unlock_at: '2099-01-01T00:00:00Z',
    live_activity_enabled: true, unlock_mode: 'time', owner_id: 'me', cover_key: null,
  },
};

let appStateListener: (state: 'active' | 'background') => void;

async function emit(state: 'active' | 'background') {
  await act(async () => {
    AppState.currentState = state;
    appStateListener(state);
  });
}

function deferred() {
  let resolve!: (v?: unknown) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const hook = (userId: string | null | undefined) =>
  renderHook((p: { id: string | null | undefined }) => useLiveActivities(p.id), { initialProps: { id: userId } });

describe('useLiveActivities', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    AppState.currentState = 'active';
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      appStateListener = listener as typeof appStateListener;
      return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
    });
    mockList.mockReset().mockResolvedValue({ data: [row], error: null });
    mockRpc.mockReset().mockResolvedValue({ data: null, error: null });
    mockMemberCount.mockReset().mockResolvedValue({ count: 2, error: null });
    jest.mocked(native.startLiveActivity).mockReset().mockResolvedValue('activity');
    jest.mocked(native.updateLiveActivity).mockReset().mockResolvedValue(undefined);
    jest.mocked(native.endLiveActivity).mockReset().mockResolvedValue(undefined);
  });

  it('touches nothing while the session is unknown, then starts for the real user', async () => {
    const { rerender } = await hook(undefined);
    expect(native.listActiveLiveActivities).not.toHaveBeenCalled();
    expect(native.endLiveActivity).not.toHaveBeenCalled();

    await rerender({ id: 'me' });
    await act(async () => {});
    expect(native.startLiveActivity).toHaveBeenCalledWith(expect.objectContaining({
      capsuleId: 'c1', photoCount: null, memberCount: 2, canAdd: true, openMode: 'time', coverFile: null,
    }));
  });

  it('ends every card when signed out', async () => {
    await hook(null);
    await act(async () => {});
    expect(native.endLiveActivity).toHaveBeenCalledWith('old', true);
    expect(native.startLiveActivity).not.toHaveBeenCalled();
  });

  // Every await a pass can be suspended on. `supabase` requests RESOLVE with
  // an error on network failure; native calls reject.
  const offline = { message: 'TypeError: Network request failed', code: '' };
  const denied = { message: 'permission denied', code: '42501' };
  const failurePoints = [
    { name: 'list fetch', where: 'useLiveActivities.fetch', mock: mockList, native: false },
    { name: 'media count rpc', where: 'useLiveActivities.count', mock: mockRpc, native: false },
    { name: 'member count', where: 'useLiveActivities.count', mock: mockMemberCount, native: false },
    { name: 'endLiveActivity', where: 'useLiveActivities.end', mock: jest.mocked(native.endLiveActivity) as jest.Mock, native: true },
    { name: 'startLiveActivity', where: 'useLiveActivities.upsert', mock: jest.mocked(native.startLiveActivity) as jest.Mock, native: true },
  ];

  const laterCalls = () => [
    mockList, mockRpc, mockMemberCount,
    jest.mocked(native.startLiveActivity), jest.mocked(native.updateLiveActivity),
  ].map(m => m.mock.calls.length);

  it.each(failurePoints)('reports nothing when a backgrounded pass fails at the $name', async point => {
    const request = deferred();
    point.mock.mockReturnValueOnce(request.promise);
    await hook('me');
    await act(async () => {});
    expect(point.mock).toHaveBeenCalledTimes(1);
    const before = laterCalls();

    await emit('background');
    await act(async () => {
      if (point.native) request.reject(new TypeError('Network request failed'));
      else request.resolve({ data: null, count: null, error: offline });
    });

    expect(reportError).not.toHaveBeenCalled();
    expect(laterCalls()).toEqual(before);
  });

  it.each(failurePoints)('still reports a current pass failing at the $name', async point => {
    const request = deferred();
    point.mock.mockReturnValueOnce(request.promise);
    await hook('me');
    await act(async () => {});
    expect(point.mock).toHaveBeenCalledTimes(1);

    const failure = point.native ? new Error('native failure') : denied;
    await act(async () => {
      if (point.native) request.reject(failure);
      else request.resolve({ data: null, count: null, error: failure });
    });

    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(failure, expect.objectContaining({ where: point.where }));
  });

  it('reports nothing when the old pass fails after the app has resumed', async () => {
    const request = deferred();
    mockRpc.mockReturnValueOnce(request.promise);
    await hook('me');
    await act(async () => {});
    expect(mockRpc).toHaveBeenCalledTimes(1);

    await emit('background');
    await emit('active');
    expect(mockList).toHaveBeenCalledTimes(2);
    await act(async () => { request.resolve({ data: null, error: offline }); });

    expect(reportError).not.toHaveBeenCalled();
    expect(native.startLiveActivity).toHaveBeenCalledTimes(1);
  });

  it('ends a removed capsule\'s card and runs a pass', async () => {
    await hook('me');
    await act(async () => {});
    jest.mocked(native.endLiveActivity).mockClear();
    mockList.mockClear();

    await act(async () => { await endCapsuleLiveActivity('c1'); });
    expect(native.endLiveActivity).toHaveBeenCalledWith('c1', true);
    expect(mockList).toHaveBeenCalledTimes(1);
  });

  // The pass in flight read the capsule before it was deleted, so it starts the
  // card again; only a second pass can take it down.
  it('reruns after a pass that still lists the capsule', async () => {
    const list = deferred();
    mockList.mockReturnValueOnce(list.promise).mockResolvedValue({ data: [], error: null });
    jest.mocked(native.listActiveLiveActivities).mockResolvedValueOnce([]).mockResolvedValueOnce(['c1']);
    await hook('me');
    await act(async () => {});
    await act(async () => { await endCapsuleLiveActivity('c1'); });
    expect(mockList).toHaveBeenCalledTimes(1);

    await act(async () => { list.resolve({ data: [row], error: null }); });
    expect(mockList).toHaveBeenCalledTimes(2);
    const lastOrder = (fn: unknown) => Math.max(...(fn as jest.Mock).mock.invocationCallOrder);
    expect(native.startLiveActivity).toHaveBeenCalledTimes(1);
    expect(lastOrder(native.endLiveActivity)).toBeGreaterThan(lastOrder(native.startLiveActivity));
    expect(native.endLiveActivity).toHaveBeenLastCalledWith('c1', true);
  });

  it('reports, and does not reject, when ending a card fails', async () => {
    const failure = new Error('native failure');
    jest.mocked(native.endLiveActivity).mockRejectedValueOnce(failure);
    await expect(endCapsuleLiveActivity('c1')).resolves.toBeUndefined();
    expect(reportError).toHaveBeenCalledWith(failure, {
      where: 'useLiveActivities.endCapsule', extra: { capsuleId: 'c1' },
    });
  });

  it('runs no pass after the hook has unmounted', async () => {
    const { unmount } = await hook('me');
    await act(async () => {});
    await unmount();
    mockList.mockClear();

    await act(async () => { await endCapsuleLiveActivity('c1'); });
    expect(mockList).not.toHaveBeenCalled();
  });
});
