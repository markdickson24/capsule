import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { limitSheet } from '../../../lib/limitSheet';
import CreateGroupScreen from '../CreateGroupScreen';

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn(), replace: jest.fn(), setOptions: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
}));

let mockPro = false;
jest.mock('../../../hooks/useEntitlements', () => ({
  useEntitlements: () => ({ isPro: mockPro, loading: false }),
}));

const mockRpc = jest.fn((..._args: any[]) => Promise.resolve({ data: 'g1', error: null }));
const mockInsert = jest.fn();
jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    rpc: (...args: any[]) => mockRpc(...args),
    from: (table: string) => {
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        or: () => chain,
        maybeSingle: () => chain,
        insert: (rows: any) => { mockInsert(rows); return chain; },
        then: (resolve: (v: any) => void) => {
          if (table === 'friendships') {
            const sam = { id: 'sam', display_name: 'Sam Okafor', avatar_url: null };
            return resolve({ data: [{ requester_id: 'me', addressee_id: 'sam', addressee: sam }], error: null });
          }
          if (table === 'users') return resolve({ data: { display_name: 'Jordan Reyes', avatar_url: null }, error: null });
          resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  },
}));

const open = async () => {
  sessionStore.set({ user: { id: 'me' } } as any);
  await render(<AllProviders><CreateGroupScreen /></AllProviders>);
};
const type = (text: string) => fireEvent.changeText(screen.getByLabelText('Group name'), text);
const press = (label: string) => fireEvent.press(screen.getByLabelText(label));

describe('CreateGroupScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cache.clear();
    mockPro = false;
  });

  it('waits for a name', async () => {
    await open();
    await act(async () => { await press('Create group'); });
    expect(mockRpc).not.toHaveBeenCalled();
    await type('Sunday Hikers');
    await act(async () => { await press('Create group'); });
    expect(mockRpc).toHaveBeenCalledWith('create_group_with_creator', expect.objectContaining({
      p_name: 'Sunday Hikers', p_recurrence_interval: 'manual', p_anchor_hour: null, p_reminder_lead_hours: null,
    }));
    expect(mockNavigation.replace).toHaveBeenCalledWith('GroupDetail', { groupId: 'g1', justCreated: true });
  });

  it('shows a free account the gate and stays on Off', async () => {
    const gate = jest.spyOn(limitSheet, 'show');
    await open();
    await press('Monthly');
    expect(gate).toHaveBeenCalledWith(expect.objectContaining({ title: 'Repeating groups come with Capsule Pro' }));
    expect(screen.getByText('Only when someone in the group starts one.')).toBeTruthy();
    expect(screen.getByText('Want it to repeat?')).toBeTruthy();
  });

  it('creates a repeating group for Pro', async () => {
    mockPro = true;
    await open();
    expect(screen.queryByText('Want it to repeat?')).toBeNull();
    await type('Sunday Hikers');
    await press('Monthly');
    await act(async () => { await press('Create group'); });
    expect(mockRpc).toHaveBeenCalledWith('create_group_with_creator', expect.objectContaining({
      p_recurrence_interval: 'monthly', p_unlock_duration_hours: 720, p_reminder_lead_hours: 24,
      p_anchor_day_of_month: expect.any(Number), p_anchor_hour: expect.any(Number),
    }));
  });

  it('starts a weekly group on Sundays at 8 PM', async () => {
    mockPro = true;
    await open();
    await type('Owen Hall');
    await press('Weekly');
    expect(screen.getByLabelText('Opens on, Sunday')).toBeTruthy();
    expect(screen.getByLabelText('Time, 8 PM')).toBeTruthy();
    await press('Time, 8 PM');
    expect(screen.getByText('What time?')).toBeTruthy();
    await act(async () => { await press('Done'); });
    await act(async () => { await press('Create group'); });
    expect(mockRpc).toHaveBeenCalledWith('create_group_with_creator', expect.objectContaining({
      p_anchor_weekday: 0, p_anchor_hour: 20, p_anchor_minute: 0,
    }));
  });

  it("keeps the choices through Who's in", async () => {
    mockPro = true;
    await open();
    await type('Sunday Hikers');
    await press('Weekly');
    await press('Add people');
    await waitFor(() => expect(screen.getByLabelText('Sam Okafor')).toBeTruthy());
    await press('Sam Okafor');
    expect(screen.getByLabelText('Remove Sam')).toBeTruthy();
    await press('Done · 1 added');
    expect(screen.getByDisplayValue('Sunday Hikers')).toBeTruthy();
    expect(screen.getByText('2 people')).toBeTruthy();
    await act(async () => { await press('Create group'); });
    expect(mockRpc).toHaveBeenCalledWith('create_group_with_creator', expect.objectContaining({ p_recurrence_interval: 'weekly' }));
    expect(mockInsert).toHaveBeenCalledWith([{ group_id: 'g1', user_id: 'sam' }]);
  });
});
