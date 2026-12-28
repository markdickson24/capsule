import React from 'react';
import { act, render, fireEvent, waitFor, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { toast } from '../../../lib/toast';
import { blockStore } from '../../../lib/blocks';
import * as friends from '../../../lib/friends';
import NotificationsScreen from '../NotificationsScreen';

// Blocking someone must also take their requests, invites and reactions out of Alerts.

const mockBase = {
  capsule_id: null, group_id: null, actor_id: null, read_at: null, count: null,
  capsules: null, groups: null, actor: null, sent_at: '2026-09-01T00:00:00.000Z',
};
const mockRequest = (id: string, actor: string, name: string) => ({
  ...mockBase, id, type: 'friend_request', actor_id: actor,
  actor: { id: actor, display_name: name, avatar_url: null },
});
const mockCapsule = (id: string, title: string) => ({
  id, title, owner_id: 'u-bad', owner: { display_name: 'Mallory' },
});

const mockRows = [
  mockRequest('n-bad-request', 'u-bad', 'Mallory'),
  mockRequest('n-friend', 'u-ok', 'Sofia'),
  { ...mockBase, id: 'n-bad-invite', type: 'invite', capsule_id: 'cap-1', capsules: mockCapsule('cap-1', 'Trap') },
  { ...mockBase, id: 'n-unlock', type: 'unlock', capsule_id: 'cap-2', capsules: mockCapsule('cap-2', 'Picnic') },
];

let mockBlocked: string[] = [];
let mockLoads = 0;
const mockWrites: { table: string; op: string; filters: unknown[][] }[] = [];

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    let write: { table: string; op: string; filters: unknown[][] } | null = null;
    const start = (op: string) => { write = { table, op, filters: [] }; mockWrites.push(write); return chain; };
    const filter = (...args: unknown[]) => { write?.filters.push(args); return chain; };
    const chain: any = {
      select: () => chain,
      eq: filter,
      in: filter,
      or: filter,
      is: filter,
      neq: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: () => chain,
      insert: () => start('insert'),
      update: () => start('update'),
      delete: () => start('delete'),
      then: (resolve: (v: any) => void) => {
        // Writes succeed but change nothing: the rows stay unread.
        if (write) return resolve({ data: [{ requester_id: 'u-ok' }], error: null });
        if (table === 'notifications') { mockLoads++; return resolve({ data: mockRows, error: null }); }
        if (table === 'blocked_users') return resolve({ data: mockBlocked.map(blocked_id => ({ blocked_id })), error: null });
        resolve({ data: [{ id: 'mem-1', capsule_id: 'cap-1' }], error: null });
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

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 50)));
const sweeps = () => mockWrites.filter(w => w.table === 'notifications' && w.filters.some(f => f[0] === 'id' && Array.isArray(f[1])));

describe('NotificationsScreen with blocked people', () => {
  beforeEach(() => {
    cache.clear();
    toast.clear();
    blockStore.clear();
    mockBlocked = [];
    mockLoads = 0;
    mockWrites.length = 0;
    sessionStore.set({ user: { id: 'me' } } as any);
  });

  it('hides their request and invite, keeps the unlock alert, and marks the hidden rows read once', async () => {
    mockBlocked = ['u-bad'];
    await blockStore.refresh();
    await render(<AllProviders><NotificationsScreen /></AllProviders>);

    await waitFor(() => screen.getByText('Sofia'));
    await settle();
    expect(screen.queryByText('Mallory')).toBeNull();
    expect(screen.queryByLabelText('Accept invite to Trap')).toBeNull();
    expect(screen.getByText('Picnic', { exact: false })).toBeTruthy();

    expect(sweeps().map(w => w.filters.find(f => f[0] === 'id')![1])).toEqual([['n-bad-request', 'n-bad-invite']]);
    const loads = mockLoads;
    await settle();
    expect(mockLoads).toBe(loads);
  });

  it('takes the cards away as soon as they are blocked', async () => {
    await render(<AllProviders><NotificationsScreen /></AllProviders>);
    await waitFor(() => screen.getByText('Mallory'));
    await settle();
    expect(sweeps()).toHaveLength(0);

    mockBlocked = ['u-bad'];
    await act(() => blockStore.block('u-bad'));

    await waitFor(() => expect(screen.queryByText('Mallory')).toBeNull());
    expect(screen.queryByLabelText('Accept invite to Trap')).toBeNull();
    await waitFor(() => expect(sweeps()).toHaveLength(1));
  });

  // The request may have been accepted on their profile since this card loaded.
  it('declines only a pending request, never an accepted friendship', async () => {
    await render(<AllProviders><NotificationsScreen /></AllProviders>);
    await waitFor(() => screen.getByText('Sofia'));

    await fireEvent.press(screen.getByLabelText('Decline friend request from Sofia'));
    await fireEvent.press(screen.getByLabelText('Decline'));
    await settle();

    const remove = mockWrites.find(w => w.table === 'friendships' && w.op === 'delete')!;
    expect(remove.filters).toContainEqual(['status', 'pending']);
  });

  it('says so when the request being accepted was withdrawn', async () => {
    const accept = jest.spyOn(friends, 'acceptFriendRequest').mockResolvedValue({ status: 'none' } as any);
    await render(<AllProviders><NotificationsScreen /></AllProviders>);
    await waitFor(() => screen.getByText('Sofia'));

    await fireEvent.press(screen.getByLabelText('Accept friend request from Sofia'));

    await waitFor(() => expect(toast.get()?.message).toBe('That request is no longer there.'));
    expect(mockWrites.some(w => w.table === 'notifications' && w.filters.some(f => f[1] === 'n-friend'))).toBe(true);
    accept.mockRestore();
  });
});
