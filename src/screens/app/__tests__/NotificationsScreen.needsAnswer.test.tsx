import React from 'react';
import { render, fireEvent, waitFor, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import NotificationsScreen from '../NotificationsScreen';

// A pending invite and a friend request are questions: they sit under "Needs
// your answer", and "Mark all read" must not take them away with the rest.

const mockBase = {
  capsule_id: null, group_id: null, actor_id: null, read_at: null, count: null,
  capsules: null, groups: null, actor: null, sent_at: '2026-09-01T00:00:00.000Z',
};

const mockRows = [
  {
    ...mockBase, id: 'n-invite', type: 'invite', capsule_id: 'cap-1',
    capsules: { title: 'Trip', owner: { display_name: 'Jordan Lee' } },
  },
  {
    ...mockBase, id: 'n-friend', type: 'friend_request', actor_id: 'u-2',
    actor: { id: 'u-2', display_name: 'Sofia', avatar_url: null },
  },
  { ...mockBase, id: 'n-won', type: 'superlative_won', capsule_id: 'cap-2', capsules: { title: 'Picnic' } },
];

const mockUpdates: string[][] = [];
let mockError: { message: string } | null = null;

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    let filters: string[] | null = null;
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      is: () => chain,
      order: () => chain,
      limit: () => chain,
      neq: (col: string, value: string) => { filters?.push(`${col}!=${value}`); return chain; },
      update: () => { filters = []; mockUpdates.push(filters); return chain; },
      then: (resolve: (v: any) => void) => {
        if (mockError) return resolve({ data: null, error: mockError });
        if (filters) return resolve({ error: null });
        if (table === 'blocked_users') return resolve({ data: [], error: null });
        // After the write, the server only has the two questions left.
        const unread = mockUpdates.length ? mockRows.slice(0, 2) : mockRows;
        resolve({
          data: table === 'notifications' ? unread : [{ id: 'mem-1', capsule_id: 'cap-1' }],
          error: null,
        });
      },
    };
    return chain;
  }
  return {
    supabase: {
      from: mockBuilder,
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    },
  };
});

describe('NotificationsScreen', () => {
  beforeEach(() => {
    cache.clear();
    mockUpdates.length = 0;
    mockError = null;
    sessionStore.set({ user: { id: 'me' } } as any);
  });

  it('keeps invites and friend requests when everything else is marked read', async () => {
    await render(<AllProviders><NotificationsScreen /></AllProviders>);

    await waitFor(() => screen.getByText('Needs your answer'));
    expect(screen.getByText('Jordan invited you')).toBeTruthy();
    expect(screen.getByText('Wants to be friends')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Mark all notifications read'));

    await waitFor(() => expect(screen.queryByText('Picnic', { exact: false })).toBeNull());
    expect(screen.getByLabelText('Accept invite to Trip')).toBeTruthy();
    expect(screen.getByLabelText('Accept friend request from Sofia')).toBeTruthy();
    expect(mockUpdates[0]).toEqual(['type!=invite', 'type!=friend_request']);
  });

  it('offers a retry, not "all caught up", when the query fails', async () => {
    mockError = { message: 'network' };
    await render(<AllProviders><NotificationsScreen /></AllProviders>);

    await waitFor(() => screen.getByText("Couldn't load your alerts"));
    expect(screen.queryByText('You’re all caught up')).toBeNull();
  });
});
