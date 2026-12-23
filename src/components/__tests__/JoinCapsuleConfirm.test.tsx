import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../test/renderWithProviders';
import { sessionStore } from '../../lib/sessionStore';
import { JoinCapsuleConfirmHost, joinCapsuleConfirm } from '../JoinCapsuleConfirm';

jest.mock('../../lib/navigationRef', () => ({ navigationRef: { isReady: () => true, navigate: jest.fn() } }));

let mockPending = false;
const mockWrites: string[] = [];
jest.mock('../../lib/supabase', () => {
  const chain: any = {
    insert: () => { mockWrites.push('insert'); return chain; },
    update: () => { mockWrites.push('update'); return chain; },
    eq: () => chain,
    then: (resolve: (v: any) => void) => resolve({ error: null }),
  };
  return {
    supabase: {
      rpc: () => Promise.resolve({
        data: [{ id: 'cap-1', title: 'Beach trip', owner_name: 'Maya', member_count: 1, already_member: false, is_pending: mockPending }],
        error: null,
      }),
      from: () => chain,
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    },
  };
});

describe('join sheet', () => {
  beforeEach(() => {
    mockWrites.length = 0;
    sessionStore.set({ user: { id: 'me' } } as any);
  });

  it.each([[false, 'insert'], [true, 'update']])('writes nothing until Accept (pending %s)', async (pending, op) => {
    mockPending = pending;
    await render(<JoinCapsuleConfirmHost />, { wrapper: AllProviders });
    await act(async () => { await joinCapsuleConfirm.request('cap-1'); });
    expect(screen.getByText('by Maya · 1 member')).toBeTruthy();
    expect(mockWrites).toHaveLength(0);
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Accept invite' })); });
    expect(mockWrites).toEqual([op]);
  });
});
