import React from 'react';
// A failed load must not read as an empty capsule.

import { render, waitFor, screen, fireEvent } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { reportError } from '../../../lib/sentry';
import { toast } from '../../../lib/toast';
import ManageMembersScreen from '../ManageMembersScreen';

jest.mock('../../../lib/sentry', () => ({ reportError: jest.fn() }));

const MEMBERS = [
  { user_id: 'owner-1', role: 'owner', joined_at: '2025-01-01T00:00:00.000Z', users: { display_name: 'Olive', avatar_url: null } },
  { user_id: 'guest-1', role: 'contributor', joined_at: '2025-01-02T00:00:00.000Z', users: { display_name: 'Gus', avatar_url: null } },
];

let mockSelects: { data: unknown; error: unknown }[] = [];
let mockDeleteResult: { error: unknown } = { error: null };

jest.mock('../../../lib/supabase', () => {
  function mockBuilder() {
    let deleting = false;
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      delete: () => { deleting = true; return chain; },
      then: (resolve: (v: any) => void) => resolve(deleting ? mockDeleteResult : mockSelects.shift()),
    };
    return chain;
  }
  return { supabase: { from: mockBuilder, auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: jest.fn() } } }) } } };
});

async function open() {
  await render(
    <AllProviders>
      <ManageMembersScreen
        route={{ key: 'ManageMembers', name: 'ManageMembers', params: { capsuleId: 'c1' } } as any}
        navigation={{ goBack: jest.fn() } as any}
      />
    </AllProviders>,
  );
}

describe('ManageMembersScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sessionStore.set({ user: { id: 'owner-1' } } as any);
    mockDeleteResult = { error: null };
  });

  it('shows Try again, not an empty list, when loading fails, and it recovers', async () => {
    const error = { message: 'network error' };
    mockSelects = [{ data: null, error }, { data: MEMBERS, error: null }];
    await open();

    await waitFor(() => expect(screen.getByText("Couldn't load the people here.")).toBeTruthy());
    expect(screen.queryByText(/0 people/)).toBeNull();
    expect(screen.getByLabelText('Back')).toBeTruthy();
    expect(reportError).toHaveBeenCalledWith(error, { where: 'ManageMembers.fetchMembers', extra: { capsuleId: 'c1' } });

    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(screen.getByText('Gus')).toBeTruthy());
    expect(screen.queryByText("Couldn't load the people here.")).toBeNull();
  });

  it('restores the row and reports when a removal fails', async () => {
    const error = { message: 'denied' };
    mockSelects = [{ data: MEMBERS, error: null }];
    mockDeleteResult = { error };
    const toastError = jest.spyOn(toast, 'error');
    await open();

    await waitFor(() => expect(screen.getByText('Gus')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('Remove Gus'));
    await fireEvent.press(screen.getAllByText('Remove').at(-1)!);

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.getByText('Gus')).toBeTruthy();
    expect(reportError).toHaveBeenCalledWith(error, { where: 'ManageMembers.confirmRemove', extra: { capsuleId: 'c1' } });
  });

  it('counts one person in the singular', async () => {
    mockSelects = [{ data: [MEMBERS[0]], error: null }];
    await open();

    expect(await screen.findByText('1 person in this capsule')).toBeTruthy();
  });
});
