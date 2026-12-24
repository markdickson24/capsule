import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { useLiveActivities } from '../useLiveActivities';
import * as native from '../../../modules/expo-live-activity';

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

jest.mock('../../lib/supabase', () => {
  const mockRow = {
    live_activity_override: null,
    role: 'owner',
    capsules: {
      id: 'c1', title: 'Trip', status: 'active', created_at: '2026-01-01T00:00:00Z',
      contribution_start_at: null, contribution_lock_at: null, unlock_at: '2099-01-01T00:00:00Z',
      live_activity_enabled: true, unlock_mode: 'time', owner_id: 'me', cover_key: null,
    },
  };
  const mockBuilder: any = {
    select: () => mockBuilder,
    eq: () => mockBuilder,
    not: () => mockBuilder,
    is: () => mockBuilder,
    // The capsule list and the member count both end the chain by awaiting it.
    then: (resolve: (v: unknown) => void) => resolve({ data: [mockRow], count: 2, error: null }),
  };
  return { supabase: { from: () => mockBuilder, rpc: async () => ({ data: null, error: { message: 'x' } }) } };
});

const hook = (userId: string | null | undefined) =>
  renderHook((p: { id: string | null | undefined }) => useLiveActivities(p.id), { initialProps: { id: userId } });

describe('useLiveActivities', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    AppState.currentState = 'active';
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
});
