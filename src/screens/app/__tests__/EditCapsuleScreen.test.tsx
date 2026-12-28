import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { toast } from '../../../lib/toast';
import EditCapsuleScreen from '../EditCapsuleScreen';

jest.mock('../../../hooks/useCapsuleCovers', () => ({ useCapsuleCovers: () => ({}) }));

const mockRow = {
  owner_id: 'owner', title: 'Cabin Trip', description: 'Bring photos', status: 'active',
  unlock_at: '2030-06-01T16:00:00.000Z', contribution_lock_at: null, contribution_start_at: null,
  unlock_mode: 'time', superlative_voting_hours: 48, live_activity_enabled: true,
  owner_preview_locked: true, cover_key: null,
  capsule_members: [{ joined_at: '2026-01-01' }, { joined_at: '2026-01-02' }, { joined_at: null }],
};
let mockLoad: { data: any; error: any };
let mockSaved: { error: any; count: number | null };
const mockUpdate = jest.fn();
const mockEq = jest.fn();
jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    from: () => {
      let writing = false;
      const chain: any = {
        select: () => chain,
        single: () => chain,
        eq: (column: string, value: string) => { if (writing) mockEq(column, value); return chain; },
        update: (patch: any, options: any) => { writing = true; mockUpdate(patch, options); return chain; },
        then: (resolve: (v: any) => void) => resolve(writing ? mockSaved : mockLoad),
      };
      return chain;
    },
  },
}));

let mockGuard: { prevent: boolean; ask: (e: { data: { action: any } }) => void };
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  usePreventRemove: (prevent: boolean, ask: any) => { mockGuard = { prevent, ask }; },
}));

const navigation = { goBack: jest.fn(), navigate: jest.fn(), dispatch: jest.fn() };

async function open(userId = 'owner') {
  sessionStore.set({ user: { id: userId } } as any);
  await render(
    <AllProviders>
      <EditCapsuleScreen navigation={navigation as any} route={{ params: { capsuleId: 'c1' } } as any} />
    </AllProviders>,
  );
}
const loaded = () => waitFor(() => expect(screen.getByDisplayValue('Cabin Trip')).toBeTruthy());
const press = (label: string | RegExp) => act(async () => { await fireEvent.press(screen.getByLabelText(label)); });
const rename = (text: string) => fireEvent.changeText(screen.getByLabelText('Capsule name'), text);
const saveDisabled = () => screen.getByLabelText('Save changes').props.accessibilityState.disabled;

describe('EditCapsuleScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    cache.clear();
    mockLoad = { data: mockRow, error: null };
    mockSaved = { error: null, count: 1 };
  });

  it('enables Save only while something differs', async () => {
    await open();
    await loaded();
    expect(saveDisabled()).toBe(true);
    await rename('Cabin');
    expect(saveDisabled()).toBe(false);
    await rename('Cabin Trip ');
    expect(saveDisabled()).toBe(true);
  });

  it('saves the editable columns of a locked capsule, never surprise mode', async () => {
    await open();
    await loaded();
    await rename(' Cabin ');
    await press('Save changes');
    expect(mockUpdate).toHaveBeenCalledWith({
      title: 'Cabin',
      description: 'Bring photos',
      unlock_at: '2030-06-01T16:00:00.000Z',
      contribution_lock_at: null,
      contribution_start_at: null,
      unlock_mode: 'time',
      superlative_voting_hours: 48,
      live_activity_enabled: true,
    }, { count: 'exact' });
    expect(mockEq).toHaveBeenCalledWith('status', 'active');
    expect(navigation.goBack).toHaveBeenCalled();
  });

  it('carries the date sheet’s choice into Save, and drops it on close', async () => {
    await open();
    await loaded();
    await press(/Change date/);
    expect(screen.queryByText(/This moves the countdown/)).toBeNull();
    await press(/^Tomorrow,/);
    expect(screen.getByText('This moves the countdown for both of you.')).toBeTruthy();
    // The scrim and the X are both "Close".
    await act(async () => { await fireEvent.press(screen.getAllByLabelText('Close')[1]); });
    expect(saveDisabled()).toBe(true);

    await press(/Change date/);
    await press(/^Tomorrow,/);
    await press(/^Opens \w{3}, .* [AP]M$/);
    expect(saveDisabled()).toBe(false);
    await press('Save changes');
    const saved = new Date(mockUpdate.mock.calls[0][0].unlock_at);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    expect(saved.toDateString()).toBe(tomorrow.toDateString());
  });

  it('asks before dropping changes, and only then', async () => {
    await open();
    await loaded();
    expect(mockGuard.prevent).toBe(false);
    await rename('Cabin');
    expect(mockGuard.prevent).toBe(true);
    const action = { type: 'GO_BACK' };
    await act(async () => { mockGuard.ask({ data: { action } }); });
    expect(screen.getByText('Discard changes?')).toBeTruthy();
    expect(navigation.dispatch).not.toHaveBeenCalled();
    await act(async () => { await fireEvent.press(screen.getByText('Discard')); });
    expect(navigation.dispatch).toHaveBeenCalledWith(action);
  });

  it('lets a saved capsule go without asking', async () => {
    await open();
    await loaded();
    await rename('Cabin');
    await press('Save changes');
    expect(mockGuard.prevent).toBe(false);
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('does not ask about a capsule that has already opened', async () => {
    mockSaved = { error: null, count: 0 };
    await open();
    await loaded();
    await rename('Cabin');
    await press('Save changes');
    expect(mockGuard.prevent).toBe(false);
  });

  it('comes back to More options after a date picked from it', async () => {
    await open();
    await loaded();
    await act(async () => { await fireEvent.press(screen.getByText('More options')); });
    await press(/^Uploads close,/);
    await waitFor(() => expect(screen.getByText('When do uploads close?')).toBeTruthy());
    await press(/^Tomorrow,/);
    await press(/^Uploads close \w{3}, /);
    await waitFor(() => expect(screen.getByLabelText(/^Uploads close, \w/)).toBeTruthy());
    expect(screen.queryByLabelText('Uploads close, When it opens')).toBeNull();
    expect(saveDisabled()).toBe(false);
  });

  it('renames a capsule whose date has passed without asking for a new one', async () => {
    mockLoad = { data: { ...mockRow, unlock_mode: 'both', unlock_at: '2020-06-01T16:00:00.000Z' }, error: null };
    await open();
    await loaded();
    await rename('Cabin');
    await press('Save changes');
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Cabin', unlock_at: '2020-06-01T16:00:00.000Z' }), { count: 'exact' });
  });

  it('rejects an empty name without saving', async () => {
    await open();
    await loaded();
    await rename('  ');
    await press('Save changes');
    expect(screen.getByText('Give your capsule a name.')).toBeTruthy();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('stays put and says so when the save fails', async () => {
    mockSaved = { error: { message: 'nope' }, count: null };
    const error = jest.spyOn(toast, 'error');
    await open();
    await loaded();
    await rename('Cabin');
    await press('Save changes');
    expect(error).toHaveBeenCalled();
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(saveDisabled()).toBe(false);
  });

  it('reports a capsule that opened in the meantime', async () => {
    mockSaved = { error: null, count: 0 };
    await open();
    await loaded();
    await rename('Cabin');
    await press('Save changes');
    expect(screen.getByText('This capsule has already opened.')).toBeTruthy();
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(saveDisabled()).toBe(true);
  });

  it('sends a non-owner back', async () => {
    await open('someone-else');
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(screen.queryByDisplayValue('Cabin Trip')).toBeNull();
  });

  it('offers a retry when loading fails', async () => {
    mockLoad = { data: null, error: { message: 'offline' } };
    await open();
    await waitFor(() => expect(screen.getByText('Couldn’t load this capsule')).toBeTruthy());
    expect(navigation.goBack).not.toHaveBeenCalled();
    mockLoad = { data: mockRow, error: null };
    await act(async () => { await fireEvent.press(screen.getByText('Try again')); });
    await loaded();
  });
});
