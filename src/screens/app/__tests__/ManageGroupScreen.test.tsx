import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { toast } from '../../../lib/toast';
import ManageGroupScreen from '../ManageGroupScreen';

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
let mockFocus: () => void = () => {};
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: { groupId: 'g1' } }),
  // Kept so a test can focus the screen again.
  useFocusEffect: (effect: () => void) => {
    const React = require('react');
    if (String(effect).includes('refreshMembers')) mockFocus = effect;
    React.useEffect(effect, [effect]);
  },
}));
jest.mock('../../../hooks/useEntitlements', () => ({
  useEntitlements: () => ({ isPro: true, loading: false }),
}));

let mockUpdateError: { message: string } | null = null;
let mockInterval = 'monthly';
let mockCollecting: { unlock_at: string } | null = null;
const mockUpdate = jest.fn();
jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    from: (table: string) => {
      let writing = false;
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        gt: () => chain,
        order: () => chain,
        limit: () => chain,
        single: () => chain,
        update: (patch: any) => { writing = true; mockUpdate(patch); return chain; },
        then: (resolve: (v: any) => void) => {
          if (writing) return resolve({ error: mockUpdateError });
          if (table === 'groups') {
            return resolve({ error: null, data: {
              id: 'g1', name: 'Sunday Hikers', created_by: 'owner', recurrence_interval: mockInterval,
              unlock_duration_hours: 672, reminder_lead_hours: 24, recurrence_paused_at: null,
              anchor_day_of_month: 3, anchor_hour: 12, anchor_minute: 0,
            } });
          }
          if (table === 'capsules') return resolve({ error: null, data: mockCollecting ? [mockCollecting] : [] });
          resolve({ error: null, data: [
            { user_id: 'owner', joined_at: '2026-01-01', users: { display_name: 'Jordan Reyes', avatar_url: null } },
          ] });
        },
      };
      return chain;
    },
  },
}));

async function open() {
  sessionStore.set({ user: { id: 'owner' } } as any);
  await render(<AllProviders><ManageGroupScreen /></AllProviders>);
  await waitFor(() => expect(screen.getByDisplayValue('Sunday Hikers')).toBeTruthy());
}
const rename = (text: string) => fireEvent.changeText(screen.getByLabelText('Group name'), text);
const saveDisabled = () => screen.getByLabelText('Save').props.accessibilityState.disabled;

describe('ManageGroupScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cache.clear();
    mockUpdateError = null;
    mockInterval = 'monthly';
    mockCollecting = null;
  });

  it('enables Save only once something changed', async () => {
    await open();
    expect(saveDisabled()).toBe(true);
    await rename('Hikers');
    expect(saveDisabled()).toBe(false);
    await rename('Sunday Hikers');
    expect(saveDisabled()).toBe(true);
  });

  it('renames without touching the schedule or the reminder', async () => {
    await open();
    await rename('Hikers');
    await act(async () => { await fireEvent.press(screen.getByLabelText('Save')); });
    expect(mockUpdate).toHaveBeenCalledWith({ name: 'Hikers' });
    expect(mockNavigation.goBack).toHaveBeenCalled();
  });

  it('puts the switch back when pausing fails', async () => {
    mockUpdateError = { message: 'nope' };
    const error = jest.spyOn(toast, 'error');
    await open();
    await act(async () => { await fireEvent(screen.getByLabelText('Run the schedule'), 'valueChange', false); });
    expect(error).toHaveBeenCalledWith("Couldn't pause this group — try again.");
    expect(screen.getByText('Schedule is running')).toBeTruthy();
    expect(saveDisabled()).toBe(true);
  });

  it('keeps unsaved edits when the screen is focused again', async () => {
    await open();
    await rename('Hikers');
    await act(async () => { mockFocus(); });
    expect(screen.getByDisplayValue('Hikers')).toBeTruthy();
    expect(saveDisabled()).toBe(false);
  });

  it('sets a day and a time, never how long it stays locked', async () => {
    await open();
    expect(screen.getByText('Opens on')).toBeTruthy();
    expect(screen.getByText('Time')).toBeTruthy();
    expect(screen.getByText('Reminder')).toBeTruthy();
    expect(screen.queryByText('Stays locked')).toBeNull();
  });

  it('says a change waits for the next capsule while one is collecting', async () => {
    mockCollecting = { unlock_at: new Date(Date.now() + 3 * 86_400_000).toISOString() };
    await open();
    expect(screen.getByText('Changes start with the next capsule. This one keeps its date.')).toBeTruthy();
  });

  it('says a capsule starts at once when a manual group starts repeating', async () => {
    mockInterval = 'manual';
    await open();
    expect(screen.queryByText('Within a minute of saving')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Weekly'));
    expect(screen.getByText('Within a minute of saving')).toBeTruthy();
  });
});
