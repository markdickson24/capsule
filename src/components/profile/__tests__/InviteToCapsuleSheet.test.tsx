import React from 'react';
import { act, render, fireEvent, waitFor, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { toast } from '../../../lib/toast';
import { limitSheet } from '../../../lib/limitSheet';
import InviteToCapsuleSheet from '../InviteToCapsuleSheet';

// Inviting someone from their profile.

let mockInsertError: { code?: string; message: string } | null = null;
let mockCapsule: Record<string, unknown> = {};
const mockInvoke = jest.fn((..._args: unknown[]) => Promise.resolve({ data: null, error: null }));

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    let insert = false;
    const chain: any = {
      select: () => chain, eq: () => chain, in: () => chain, is: () => chain, not: () => chain,
      order: () => chain, limit: () => chain,
      insert: () => { insert = true; return chain; },
      then: (resolve: (v: any) => void) => {
        if (insert) return resolve({ error: mockInsertError });
        resolve({ data: table === 'capsules' ? [mockCapsule] : [], error: null });
      },
    };
    return chain;
  }
  return {
    supabase: {
      from: mockBuilder,
      functions: { invoke: (...args: unknown[]) => mockInvoke(...args) },
      storage: { from: () => ({ createSignedUrls: () => Promise.resolve({ data: [], error: null }) }) },
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    },
  };
});

const onClose = jest.fn();

async function invite() {
  await render(
    <AllProviders>
      <InviteToCapsuleSheet visible userId="friend-1" name="Sofia" onClose={onClose} />
    </AllProviders>,
  );
  await fireEvent.press(await waitFor(() => screen.getByLabelText('Invite to Trip')));
}

describe('InviteToCapsuleSheet', () => {
  let show: jest.SpyInstance;

  beforeEach(() => {
    toast.clear();
    onClose.mockClear();
    mockInvoke.mockClear();
    mockInsertError = null;
    mockCapsule = {
      id: 'cap-1', owner_id: 'me', title: 'Trip', status: 'active', cover_key: null,
      unlock_at: '2030-01-01T00:00:00.000Z', unlock_mode: 'timer',
      from_schedule: false, group: null, owner: { subscription_tier: 'free' },
    };
    show = jest.spyOn(limitSheet, 'show').mockImplementation(() => {});
    sessionStore.set({ user: { id: 'me' } } as any);
  });

  afterEach(() => show.mockRestore());

  it('sends the push once the invite is saved', async () => {
    await invite();
    await waitFor(() => screen.getByText('Invited'));
    expect(mockInvoke).toHaveBeenCalledWith('send-invite-push', { body: { capsuleId: 'cap-1', inviteeId: 'friend-1' } });
  });

  it('sends no push when the invite failed', async () => {
    mockInsertError = { message: 'network' };
    await invite();
    await waitFor(() => screen.getByText(/^Couldn.t send/));
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  // A retry after the first answer was lost.
  it('shows an existing invite as invited, without a second push', async () => {
    mockInsertError = { code: '23505', message: 'duplicate key value' };
    await invite();
    await waitFor(() => screen.getByText('Invited'));
    expect(screen.queryByText(/^Couldn.t send/)).toBeNull();
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  // Retrying can never work on a full capsule.
  it('explains the limit on a full capsule instead of offering a retry', async () => {
    mockInsertError = { message: 'MEMBER_LIMIT_REACHED' };
    await invite();
    await waitFor(() => expect(show).toHaveBeenCalledWith(expect.objectContaining({
      title: 'This capsule is full',
      message: 'Capsule Pro raises the limit to 50 people.',
    })));
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByText(/^Couldn.t send/)).toBeNull();
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it.each([
    ['a group with its own limit', { group: { member_limit: 200, photo_limit: null } }],
    ['a scheduled capsule of a group I cannot read', { from_schedule: true }],
    ['an owner who is already Pro', { owner: { subscription_tier: 'pro' } }],
  ])('only says it is full for %s', async (_case, extra) => {
    Object.assign(mockCapsule, extra);
    mockInsertError = { message: 'MEMBER_LIMIT_REACHED' };
    await invite();
    await waitFor(() => expect(toast.get()?.message).toBe('This capsule is full.'));
    await act(() => new Promise(resolve => setTimeout(resolve, 700)));
    expect(show).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText(/^Couldn.t send/)).toBeNull();
  });
});
