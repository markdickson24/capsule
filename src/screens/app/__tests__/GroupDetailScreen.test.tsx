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

let mockCapsulesError: { message: string } | null = null;
let mockDeleteError: { message: string } | null = null;

const mockGroup = {
  id: 'g1', name: 'Sunday Hikers', created_by: 'owner', recurrence_interval: 'manual',
  unlock_duration_hours: 672, created_at: '2026-01-01T00:00:00.000Z', recurrence_paused_at: null,
};
const mockMembers = [
  { user_id: 'owner', joined_at: '2026-01-01', users: { display_name: 'Jordan Reyes', avatar_url: null } },
  { user_id: 'member', joined_at: '2026-01-02', users: { display_name: 'Sam Okafor', avatar_url: null } },
];

jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    from: (table: string) => {
      let deleting = false;
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        not: () => chain,
        order: () => chain,
        single: () => chain,
        delete: () => { deleting = true; return chain; },
        then: (resolve: (v: any) => void) => {
          if (deleting) return resolve({ error: mockDeleteError });
          if (table === 'groups') return resolve({ data: mockGroup, error: null });
          if (table === 'group_members') return resolve({ data: mockMembers, error: null });
          if (table === 'capsules') return resolve({ data: mockCapsulesError ? null : [], error: mockCapsulesError });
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
});
