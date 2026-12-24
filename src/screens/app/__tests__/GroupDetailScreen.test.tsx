import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { toast } from '../../../lib/toast';
import GroupDetailScreen from '../GroupDetailScreen';

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: { groupId: 'g1' } }),
}));

let mockEntitlements = { isPro: true, loading: false };
jest.mock('../../../hooks/useEntitlements', () => ({
  useEntitlements: () => mockEntitlements,
}));
jest.mock('react-native-qrcode-svg', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return ({ value }: { value: string }) => React.createElement(Text, null, `QR ${value}`);
});

let mockCapsules: any[] = [];
let mockMedia: any[] = [];
const mockRpc = jest.fn((name: string, _args?: any) => Promise.resolve(
  name === 'reset_group_invite_code' ? { data: 'newcode', error: null } : { data: 41, error: null },
));
const mockSign = jest.fn((keys: string[], _ttl?: number) =>
  Promise.resolve({ data: keys.map(k => ({ signedUrl: `https://x/${k}` })), error: null }));
let mockCapsulesError: { message: string } | null = null;
let mockDeleteError: { message: string } | null = null;

const manualGroup = {
  id: 'g1', name: 'Sunday Hikers', created_by: 'owner', recurrence_interval: 'manual',
  unlock_duration_hours: 672, created_at: '2026-01-01T00:00:00.000Z', recurrence_paused_at: null,
  invite_code: 'owen', time_zone: 'UTC', next_capsule_at: null,
};
const weeklyGroup = { ...manualGroup, recurrence_interval: 'weekly', anchor_weekday: 0, anchor_hour: 20, anchor_minute: 0 };
let mockGroup: any = manualGroup;
const DAY = 86_400_000;
const scheduled = (id: string, over: object = {}) => ({
  id, title: 'Sunday Hikers — Feb 1 – 7', status: 'active', unlock_at: new Date(Date.now() + 3 * DAY).toISOString(),
  unlock_mode: 'time', unlocked_at: null, contribution_start_at: null, created_at: '2026-01-01T00:00:00.000Z',
  from_schedule: true, owner_id: 'owner', cover_key: null, group_id: 'g1', ...over,
});
const openedWeek = scheduled('old', { status: 'unlocked', unlock_at: '2026-02-08T20:00:00.000Z', unlocked_at: '2026-02-08T20:00:00.000Z' });
const mockMembers = [
  { user_id: 'owner', joined_at: '2026-01-01', users: { display_name: 'Jordan Reyes', avatar_url: null } },
  { user_id: 'member', joined_at: '2026-01-02', users: { display_name: 'Sam Okafor', avatar_url: null } },
];

jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    rpc: (name: string, args: any) => mockRpc(name, args),
    storage: { from: () => ({ createSignedUrls: (keys: string[], ttl: number) => mockSign(keys, ttl) }) },
    from: (table: string) => {
      let deleting = false;
      let weekPhotos = false;
      let badOrder = false;
      const chain: any = {
        select: (columns: string) => { if (columns?.includes('total:')) weekPhotos = true; return chain; },
        eq: () => chain,
        in: () => chain,
        limit: () => chain,
        not: () => chain,
        // PostgREST applies `media.order` to every embed of that table, the count
        // included, and answers 400.
        order: (_column: string, opts?: { referencedTable?: string }) => {
          if (weekPhotos && opts?.referencedTable === 'media') badOrder = true;
          return chain;
        },
        single: () => chain,
        delete: () => { deleting = true; return chain; },
        then: (resolve: (v: any) => void) => {
          if (deleting) return resolve({ error: mockDeleteError });
          if (table === 'groups') return resolve({ data: mockGroup, error: null });
          if (table === 'group_members') return resolve({ data: mockMembers, error: null });
          if (badOrder) return resolve({ data: null, error: { message: 'media.uploaded_at must appear in the GROUP BY clause' } });
          if (weekPhotos) return resolve({ data: mockMedia, error: null });
          if (table === 'capsules') return resolve({ data: mockCapsulesError ? null : mockCapsules, error: mockCapsulesError });
          resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  },
}));

async function open(userId: string) {
  sessionStore.set({ user: { id: userId } } as any);
  await render(<AllProviders><GroupDetailScreen /></AllProviders>);
  await waitFor(() => expect(screen.getAllByText('Sunday Hikers').length).toBeGreaterThan(0));
}

const press = async (label: string) => fireEvent.press(screen.getByLabelText(label));

describe('GroupDetailScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cache.clear();
    mockCapsulesError = null;
    mockDeleteError = null;
    mockGroup = manualGroup;
    mockCapsules = [];
    mockMedia = [];
    mockEntitlements = { isPro: true, loading: false };
  });

  it('gives the creator add, manage and delete', async () => {
    await open('owner');
    expect(screen.getByLabelText('Add people')).toBeTruthy();
    await press('More options');
    expect(screen.getByText('Manage group')).toBeTruthy();
    expect(screen.getByText('Delete group')).toBeTruthy();
    expect(screen.queryByText('Leave group')).toBeNull();
  });

  it('gives a member only leave', async () => {
    await open('member');
    expect(screen.queryByLabelText('Add people')).toBeNull();
    await press('More options');
    expect(screen.getByText('Leave group')).toBeTruthy();
    expect(screen.queryByText('Manage group')).toBeNull();
    expect(screen.queryByText('Delete group')).toBeNull();
  });

  it('asks before deleting, and stays on the page when it fails', async () => {
    mockDeleteError = { message: 'nope' };
    const error = jest.spyOn(toast, 'error');
    await open('owner');
    await press('More options');
    await press('Delete group, Capsules you already made stay');
    expect(screen.getByText('Delete this group?')).toBeTruthy();
    expect(error).not.toHaveBeenCalled();
    await act(async () => { await press('Delete'); });
    expect(error).toHaveBeenCalledWith("Couldn't delete the group — try again.");
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
  });

  it('does not call a failed load "no capsules"', async () => {
    mockCapsulesError = { message: 'offline' };
    await open('owner');
    await waitFor(() => expect(screen.getByText('Couldn’t load the capsules')).toBeTruthy());
    expect(screen.queryByText('No capsules yet')).toBeNull();
  });

  it('starts a capsule for this group', async () => {
    await open('member');
    await press('Start a capsule');
    expect(mockNavigation.navigate).toHaveBeenCalledWith('CreateCapsule', { groupId: 'g1', groupUnlockHours: 672 });
  });

  it('adds photos to the collecting capsule of a repeating group', async () => {
    mockGroup = weeklyGroup;
    mockCapsules = [scheduled('now')];
    await open('member');
    await waitFor(() => expect(screen.getByText('41 photos waiting')).toBeTruthy());
    expect(screen.getByText('This week')).toBeTruthy();
    expect(screen.getByText('2 people')).toBeTruthy();
    expect(screen.getByText('Opens Sundays at 8 PM')).toBeTruthy();
    expect(screen.queryByLabelText('Start a capsule')).toBeNull();
    await press('Add photos');
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Tabs', { screen: 'Camera', params: { targetCapsuleId: 'now' } });
  });

  it('offers to start a capsule when a repeating group has nothing collecting', async () => {
    mockGroup = { ...weeklyGroup, recurrence_paused_at: '2026-01-02T00:00:00.000Z' };
    await open('member');
    await waitFor(() => expect(screen.getByLabelText('Start a capsule')).toBeTruthy());
    expect(screen.queryByLabelText('Add photos')).toBeNull();
  });

  it('shows an opened week as a row of thumbnails that opens the capsule', async () => {
    mockGroup = weeklyGroup;
    mockCapsules = [openedWeek];
    mockMedia = [{ id: 'old', total: [{ count: 212 }], recent: [
      { id: 'm1', uploader_id: 'member', media_type: 'photo', storage_key: 'a.jpg', thumbnail_key: 'a-t.jpg' },
      { id: 'm2', uploader_id: 'member', media_type: 'video', storage_key: 'b.mp4', thumbnail_key: null },
    ] }];
    await open('member');
    await waitFor(() => expect(screen.getByText('212 photos')).toBeTruthy());
    expect(mockSign).toHaveBeenCalledWith(['a-t.jpg'], expect.any(Number));
    await press('Feb 1 – 7, 212 photos');
    expect(mockNavigation.navigate).toHaveBeenCalledWith('CapsuleDetail', { capsuleId: 'old' });
  });

  it('tells a lapsed owner the group has stopped, and nobody else', async () => {
    mockGroup = weeklyGroup;
    mockEntitlements = { isPro: false, loading: false };
    await open('owner');
    await waitFor(() => expect(screen.getByText('Your group has stopped')).toBeTruthy());
    await screen.unmount();
    cache.clear();
    await open('member');
    await waitFor(() => expect(screen.getByLabelText('Start a capsule')).toBeTruthy());
    expect(screen.queryByText('Your group has stopped')).toBeNull();
  });

  it('never calls an owner lapsed while entitlements load', async () => {
    mockGroup = weeklyGroup;
    mockEntitlements = { isPro: false, loading: true };
    await open('owner');
    await waitFor(() => expect(screen.getByLabelText('Start a capsule')).toBeTruthy());
    expect(screen.queryByText('Your group has stopped')).toBeNull();
  });

  it('lets any member share the code but not reset it', async () => {
    await open('member');
    await press('Group code');
    expect(screen.getByText('QR https://getcapsuleapp.com/g/owen')).toBeTruthy();
    expect(screen.getByText('getcapsuleapp.com/g/owen')).toBeTruthy();
    expect(screen.getByLabelText('Share')).toBeTruthy();
    expect(screen.getByLabelText('Copy link')).toBeTruthy();
    expect(screen.queryByLabelText('Reset code')).toBeNull();
    const toasted = jest.spyOn(toast, 'show');
    await press('Copy link');
    expect(toasted).toHaveBeenCalledWith('Link copied');
  });

  it('asks the owner before resetting the code, then shows the new one', async () => {
    await open('owner');
    await press('Group code');
    await press('Reset code');
    expect(screen.getByText('This turns off every code and poster you’ve shared.')).toBeTruthy();
    expect(mockRpc).not.toHaveBeenCalledWith('reset_group_invite_code', expect.anything());
    await act(async () => { await press('Reset code'); });
    expect(mockRpc).toHaveBeenCalledWith('reset_group_invite_code', { p_group_id: 'g1' });
    expect(screen.getByText('getcapsuleapp.com/g/newcode')).toBeTruthy();
  });

  it('says so when the code cannot be reset', async () => {
    const error = jest.spyOn(toast, 'error');
    mockRpc.mockImplementation(() => Promise.resolve({ data: null, error: { message: 'nope' } }) as any);
    await open('owner');
    await press('Group code');
    await press('Reset code');
    await act(async () => { await press('Reset code'); });
    expect(error).toHaveBeenCalledWith('Couldn’t reset the code. Try again.');
  });
});
