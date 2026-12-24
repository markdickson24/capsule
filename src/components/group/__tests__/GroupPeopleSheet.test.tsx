import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { toast } from '../../../lib/toast';
import GroupPeopleSheet from '../GroupPeopleSheet';

const mockDelete = jest.fn();
jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    from: () => {
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        delete: () => { mockDelete(); return chain; },
        then: (resolve: (v: any) => void) => resolve({ data: [], error: { message: 'nope' } }),
      };
      return chain;
    },
  },
}));

const members = [
  { user_id: 'owner', joined_at: '2026-01-01', users: { display_name: 'Jordan Reyes', avatar_url: null } },
  { user_id: 'sam', joined_at: '2026-01-02', users: { display_name: 'Sam Okafor', avatar_url: null } },
];

it('asks before removing, and puts the person back when it fails', async () => {
  sessionStore.set({ user: { id: 'owner' } } as any);
  const error = jest.spyOn(toast, 'error');
  await render(
    <AllProviders>
      <GroupPeopleSheet visible onClose={jest.fn()} groupId="g1" creatorId="owner" repeats={false} members={members} onOpenPerson={jest.fn()} />
    </AllProviders>,
  );

  await fireEvent.press(screen.getByLabelText('Remove Sam Okafor'));
  expect(screen.getByText('Remove Sam?')).toBeTruthy();
  expect(mockDelete).not.toHaveBeenCalled();

  await act(async () => { await fireEvent.press(screen.getByLabelText('Remove')); });
  expect(mockDelete).toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith("Couldn't remove that member — try again.");
  expect(screen.getByText('Sam Okafor')).toBeTruthy();
  expect(screen.getByText('People · 2')).toBeTruthy();
});
