import React from 'react';
import { render, fireEvent, waitFor, screen, act } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { blockStore } from '../../../lib/blocks';
import { toast } from '../../../lib/toast';
import FriendsScreen from '../FriendsScreen';

// Regression tests: Find people said "No one found" when offline and showed an
// older query's answer; accepting a cancelled request added a friend anyway.

const mockSearches: ((v: any) => void)[] = [];
let mockRequests: object[] = [];

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    let update = false;
    let incoming = false;
    let single = false;
    let search = false;
    const chain: any = {
      select: (cols: string) => { if (cols.startsWith('requester:')) incoming = true; return chain; },
      eq: () => chain,
      or: () => chain,
      neq: () => chain,
      in: () => chain,
      limit: () => chain,
      ilike: () => { search = true; return chain; },
      maybeSingle: () => { single = true; return chain; },
      update: () => { update = true; return chain; },
      then: (resolve: (v: any) => void) => {
        if (search) { mockSearches.push(resolve); return; }
        if (update) return resolve({ data: [], error: null });
        if (table === 'friendships' && incoming) return resolve({ data: mockRequests, error: null });
        resolve({ data: single ? null : [], error: null });
      },
    };
    return chain;
  }
  const auth = { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) };
  return { supabase: { from: mockBuilder, rpc: () => Promise.resolve({ data: [], error: null }), auth } };
});

async function open() {
  await render(
    <AllProviders>
      <FriendsScreen {...({ route: { params: {} }, navigation: { goBack: jest.fn(), navigate: jest.fn() } } as any)} />
    </AllProviders>,
  );
}

async function type(text: string) {
  const before = mockSearches.length;
  await fireEvent.changeText(screen.getByPlaceholderText('Search by name'), text);
  await waitFor(() => expect(mockSearches.length).toBeGreaterThan(before));
}

const answer = (i: number, v: object) => act(async () => { mockSearches[i](v); });
const people = (name: string) => ({ data: [{ id: name, display_name: name, avatar_url: null }], error: null });

describe('FriendsScreen', () => {
  beforeEach(() => {
    mockSearches.length = 0;
    mockRequests = [];
    toast.clear();
    blockStore.clear();
    sessionStore.set({ user: { id: 'me' } } as any);
  });

  async function openFind() {
    await open();
    await waitFor(() => screen.getByText('No friends yet'));
    await fireEvent.press(screen.getAllByText('Find people')[0]);
  }

  it('a search that fails says so, not "No one found"', async () => {
    await openFind();
    await type('sam');
    await answer(0, { data: null, error: { message: 'offline' } });
    expect(screen.getByText('Couldn’t search. Try again.')).toBeTruthy();
    expect(screen.queryByText('No one found by that name.')).toBeNull();
  });

  it('an older answer arriving late is not shown', async () => {
    await openFind();
    await type('sa');
    await type('sam');
    await answer(1, people('Sam New'));
    await answer(0, people('Sa Old'));
    expect(screen.getByText('Sam New')).toBeTruthy();
    expect(screen.queryByText('Sa Old')).toBeNull();
  });

  it('accepting a request they cancelled says so and adds no friend', async () => {
    mockRequests = [{ requester: { id: 'them', display_name: 'Jordan Lee', avatar_url: null } }];
    await open();
    await waitFor(() => screen.getByLabelText('Accept friend request from Jordan Lee'));
    await fireEvent.press(screen.getByLabelText('Accept friend request from Jordan Lee'));
    await waitFor(() => expect(toast.get()?.message).toBe('That request is no longer there.'));
    expect(screen.queryByText('Jordan Lee')).toBeNull();
  });
});
