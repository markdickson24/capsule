import React from 'react';
import { render, fireEvent, waitFor, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { blockStore } from '../../../lib/blocks';
import { toast } from '../../../lib/toast';
import PublicProfileScreen from '../PublicProfileScreen';

// Regression tests: a failed block closed the confirm as if it had worked, and
// a failed friend request flipped the button back without a word.

const mockInserts: string[] = [];

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    let op: 'select' | 'insert' = 'select';
    let single = false;
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      or: () => chain,
      not: () => chain,
      in: () => chain,
      single: () => { single = true; return chain; },
      maybeSingle: () => { single = true; return chain; },
      insert: () => { op = 'insert'; mockInserts.push(table); return chain; },
      then: (resolve: (v: any) => void) => {
        if (op === 'insert') return resolve({ error: { code: '500', message: 'nope' } });
        if (table === 'users') return resolve({ data: { id: 'them', display_name: 'Jordan Lee', bio: null, avatar_url: null }, error: null });
        resolve({ data: single ? null : [], error: null });
      },
    };
    return chain;
  }
  const auth = { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) };
  return { supabase: { from: mockBuilder, auth } };
});

async function open() {
  await render(
    <AllProviders>
      <PublicProfileScreen {...({ route: { params: { userId: 'them' } }, navigation: { goBack: jest.fn(), navigate: jest.fn() } } as any)} />
    </AllProviders>,
  );
  await waitFor(() => screen.getByLabelText('Add friend'));
}

describe('PublicProfileScreen failures', () => {
  beforeEach(() => {
    mockInserts.length = 0;
    toast.clear();
    blockStore.clear();
    sessionStore.set({ user: { id: 'me' } } as any);
  });

  it('a failed block says so and leaves the buttons', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText('More options'));
    await fireEvent.press(await waitFor(() => screen.getByLabelText('Block')));
    await waitFor(() => screen.getByText('Block this user?'), { timeout: 3000 });
    await fireEvent.press(screen.getByText('Block', { exact: true }));

    await waitFor(() => expect(toast.get()?.message).toBe('Couldn’t block them — try again.'));
    expect(toast.get()?.kind).toBe('error');
    expect(screen.getByLabelText('Add friend')).toBeTruthy();
    expect(screen.getByLabelText('Invite to capsule')).toBeTruthy();
  });

  it('a failed friend request says so, and Try again sends it again', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText('Add friend'));
    await waitFor(() => screen.getByText('Couldn’t send your request.'));
    expect(screen.getByLabelText('Add friend')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Try again'));
    await waitFor(() => expect(mockInserts).toEqual(['friendships', 'friendships']));
  });
});
