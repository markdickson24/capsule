import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../test/renderWithProviders';
import { sessionStore } from '../../lib/sessionStore';
import { JoinCapsuleConfirmHost, joinCapsuleConfirm } from '../JoinCapsuleConfirm';

jest.mock('../../lib/navigationRef', () => ({ navigationRef: { isReady: () => true, navigate: jest.fn() } }));

let mockPending = false;
/** Answers to use up before the normal row: a failed or empty lookup. */
let mockAnswers: unknown[] = [];
const mockLookups: string[] = [];
const mockOffline = { data: null, error: { message: 'TypeError: Network request failed' } };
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
      rpc: (_name: string, args: any) => {
        mockLookups.push(args.p_capsule_id);
        return Promise.resolve(mockAnswers.shift() ?? {
          data: [{ id: 'cap-1', title: 'Beach trip', owner_name: 'Maya', member_count: 1, already_member: false, is_pending: mockPending }],
          error: null,
        });
      },
      from: () => chain,
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    },
  };
});

describe('join sheet', () => {
  beforeEach(() => {
    mockWrites.length = 0;
    mockLookups.length = 0;
    mockAnswers = [];
    mockPending = false;
    sessionStore.set({ user: { id: 'me' } } as any);
  });

  afterEach(async () => { await act(async () => { joinCapsuleConfirm.hide(); }); });

  it.each([[false, 'insert'], [true, 'update']])('writes nothing until Join (pending %s)', async (pending, op) => {
    mockPending = pending;
    await render(<JoinCapsuleConfirmHost />, { wrapper: AllProviders });
    await act(async () => { await joinCapsuleConfirm.request('cap-1'); });
    expect(screen.getByText('by Maya · 1 person')).toBeTruthy();
    expect(mockWrites).toHaveLength(0);
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Join capsule' })); });
    expect(mockWrites).toEqual([op]);
  });

  async function open() {
    await render(<JoinCapsuleConfirmHost />, { wrapper: AllProviders });
    await act(async () => { await joinCapsuleConfirm.request('cap-1'); });
  }
  const button = (name: string) => screen.queryByRole('button', { name });
  const press = (name: string) => act(async () => { fireEvent.press(button(name)!); });

  it('says it is the connection, and Try again looks up the same invite', async () => {
    mockAnswers = [mockOffline];
    await open();
    expect(screen.getByText('Couldn’t load this invite')).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.queryByText(/expired/)).toBeNull();
    await press('Try again');
    expect(screen.getByText('Beach trip')).toBeTruthy();
    expect(mockLookups).toEqual(['cap-1', 'cap-1']);
    // A retry is still only a look.
    expect(mockWrites).toHaveLength(0);
  });

  it('can be closed instead of retried', async () => {
    mockAnswers = [mockOffline];
    await open();
    // By its text: the sheet's backdrop is a "Close" button too.
    await act(async () => { fireEvent.press(screen.getByText('Close')); });
    expect(joinCapsuleConfirm.get().visible).toBe(false);
  });

  it('offers no retry for an invite that does not exist', async () => {
    mockAnswers = [{ data: [], error: null }];
    await open();
    expect(screen.getByText('This invite doesn’t work')).toBeTruthy();
    expect(button('Try again')).toBeNull();
    expect(screen.getByText('Close')).toBeTruthy();
  });
});
