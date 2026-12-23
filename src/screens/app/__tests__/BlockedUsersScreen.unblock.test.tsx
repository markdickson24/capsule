import React from 'react';
import { render, fireEvent, waitFor, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { blockStore } from '../../../lib/blocks';
import { toast } from '../../../lib/toast';
import BlockedUsersScreen from '../BlockedUsersScreen';

// A failed unblock must put the person back, and a blocked account without a
// profile row must still be listed.

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    let op: 'select' | 'delete' = 'select';
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      delete: () => { op = 'delete'; return chain; },
      then: (resolve: (v: any) => void) => {
        if (op === 'delete') return resolve({ error: { message: 'nope' } });
        if (table === 'blocked_users') return resolve({ data: [{ blocked_id: 'u1' }, { blocked_id: 'gone' }], error: null });
        resolve({ data: [{ id: 'u1', display_name: 'Jordan', avatar_url: null }], error: null });
      },
    };
    return chain;
  }
  const auth = { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) };
  return { supabase: { from: mockBuilder, auth } };
});

describe('BlockedUsersScreen unblock', () => {
  beforeEach(() => {
    toast.clear();
    blockStore.clear();
    sessionStore.set({ user: { id: 'me' } } as any);
  });

  it('puts the person back and says so when unblocking fails', async () => {
    await render(
      <AllProviders>
        <BlockedUsersScreen {...({ navigation: { goBack: jest.fn() } } as any)} />
      </AllProviders>,
    );
    await waitFor(() => screen.getByText('Jordan'));
    expect(screen.getByText('Member')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Unblock Jordan'));
    await waitFor(() => expect(toast.get()?.message).toBe('Couldn’t unblock — try again.'));
    expect(screen.getByText('Jordan')).toBeTruthy();
  });
});
