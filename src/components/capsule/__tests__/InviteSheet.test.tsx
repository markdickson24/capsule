import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { TIER_LIMITS } from '../../../lib/tierLimits';
import { limitSheet } from '../../../lib/limitSheet';
import { toast } from '../../../lib/toast';
import InviteSheet from '../InviteSheet';

const mockInsert = jest.fn();
const mockFindPeople = jest.fn();
jest.mock('../../../lib/peopleSearch', () => ({ findPeople: (...args: unknown[]) => mockFindPeople(...args) }));
jest.mock('../../../lib/supabase', () => ({
  supabase: {
    from: () => ({ insert: mockInsert }),
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: jest.fn() } } }) },
  },
}));
jest.mock('../../../lib/friends', () => ({
  listFriends: () => Promise.resolve([{ id: 'f1', display_name: 'Riley', avatar_url: null }]),
}));

async function inviteAtCap(tier: 'free' | 'pro', plan: 'syncing' | null) {
  await render(
    <AllProviders>
      <InviteSheet
        visible
        onClose={jest.fn()}
        capsuleId="c1"
        title="Trip"
        isOwner
        existingMemberIds={Array.from({ length: TIER_LIMITS[tier].membersPerCapsule }, (_, i) => `u${i}`)}
        ownerTier={tier}
        plan={plan}
        onInvited={jest.fn()}
      />
    </AllProviders>,
  );
  await fireEvent.press(await screen.findByLabelText(/Riley/));
}

beforeEach(() => { jest.clearAllMocks(); toast.clear(); limitSheet.hide(); });

test('a Pro owner at 50 people is told it is full, not sold Pro', async () => {
  await inviteAtCap('pro', null);
  expect(toast.get()?.message).toBe('This capsule is full.');
  expect(limitSheet.get()).toBeNull();
  expect(mockInsert).not.toHaveBeenCalled();
});

test.each([
  ['free', null, 'This capsule is full'],
  ['just bought', 'syncing' as const, 'Finishing your purchase'],
])('an owner on the free cap, %s', async (_, plan, title) => {
  await inviteAtCap('free', plan);
  await waitFor(() => expect(limitSheet.get()?.title).toBe(title), { timeout: 3000 });
  expect(mockInsert).not.toHaveBeenCalled();
});

async function search(existing: string[] = []) {
  await render(
    <AllProviders>
      <InviteSheet visible onClose={jest.fn()} capsuleId="c1" title="Trip" isOwner
        existingMemberIds={existing} ownerTier="free" onInvited={jest.fn()} />
    </AllProviders>,
  );
  await fireEvent.press(await screen.findByLabelText('Search'));
  await fireEvent.changeText(screen.getByPlaceholderText('Search by name'), 'sam');
}
const person = (id: string, display_name: string) => ({ id, display_name, avatar_url: null });

// A dropped connection used to look exactly like "nobody has that name".
test('a failed search says so', async () => {
  mockFindPeople.mockRejectedValue(new Error('offline'));
  await search();
  await screen.findByText(/Couldn’t search/);
});

test('search leaves out people already in the capsule', async () => {
  mockFindPeople.mockResolvedValue([person('in', 'Sam In'), person('new', 'Sam New')]);
  await search(['in']);
  await screen.findByLabelText('Invite Sam New');
  expect(screen.queryByLabelText('Invite Sam In')).toBeNull();
});
