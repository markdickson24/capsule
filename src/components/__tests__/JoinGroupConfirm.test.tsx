import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../test/renderWithProviders';
import { sessionStore } from '../../lib/sessionStore';
import { navigationRef } from '../../lib/navigationRef';
import { JoinCapsuleConfirmHost, joinCapsuleConfirm } from '../JoinCapsuleConfirm';
import { joinGroupConfirm } from '../JoinGroupConfirm';

jest.mock('../../lib/navigationRef', () => ({ navigationRef: { isReady: () => true, navigate: jest.fn() } }));

const mockRow = {
  group_id: 'g-1', name: 'Owen Hall', owner_name: 'Mark', member_count: 142, is_full: false, opens_at: null,
  recurrence_interval: 'weekly', early_look: false, already_member: false, has_last: false, current_capsule_id: null,
};
let mockPreview: Record<string, unknown> | null;
let mockStatus: string;
let mockJoins: string[] = [];
/** Previews held back until the test releases them, by code. */
let mockHeld: Record<string, () => void> = {};
let mockHold = false;
/** Preview lookups that fail before one gets through. */
let mockFailures = 0;
jest.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: any) => {
      if (name === 'join_group') {
        mockJoins.push(args.p_code);
        return Promise.resolve({ data: [{ status: mockStatus, group_id: 'g-1' }], error: null });
      }
      if (name === 'capsule_join_preview') {
        return Promise.resolve({ data: [{ id: 'cap-1', title: 'Beach trip', owner_name: 'Maya', member_count: 1 }], error: null });
      }
      if (mockFailures > 0) {
        mockFailures--;
        return Promise.resolve({ data: null, error: { message: 'TypeError: Network request failed' } });
      }
      const answer = { data: mockPreview ? [{ ...mockPreview, name: args.p_code === 'slow' ? 'Old Hall' : mockPreview.name }] : [], error: null };
      if (!mockHold) return Promise.resolve(answer);
      return new Promise(resolve => { mockHeld[args.p_code] = () => resolve(answer); });
    },
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
  },
}));

const navigate = (navigationRef as any).navigate as jest.Mock;
const join = () => screen.queryByRole('button', { name: 'Join group' });

async function open(row: Partial<typeof mockRow> = {}, code = 'owen') {
  mockPreview = { ...mockRow, ...row };
  await render(<JoinCapsuleConfirmHost />, { wrapper: AllProviders });
  await act(async () => { await joinGroupConfirm.request(code); });
}

beforeEach(() => {
  mockStatus = 'joined';
  mockJoins = [];
  mockHeld = {};
  mockHold = false;
  mockFailures = 0;
  navigate.mockClear();
  sessionStore.set({ user: { id: 'me' } } as any);
});
afterEach(async () => { await act(async () => { joinGroupConfirm.hide(); joinCapsuleConfirm.hide(); }); });

describe('join group sheet', () => {
  it('shows the group and joins only on the tap', async () => {
    await open({ opens_at: new Date(Date.now() + 3 * 86_400_000).toISOString() as any });
    expect(screen.getByText('Join Owen Hall?')).toBeTruthy();
    expect(screen.getByText('142 people are in')).toBeTruthy();
    expect(screen.getByText(/^Everything opens \w+day at /)).toBeTruthy();
    expect(screen.queryByText(/The owner can see photos early/)).toBeNull();
    expect(mockJoins).toHaveLength(0);
    await act(async () => { fireEvent.press(join()!); });
    expect(mockJoins).toEqual(['owen']);
    expect(navigate).toHaveBeenCalledWith('GroupDetail', { groupId: 'g-1' });
  });

  it('says when the owner can see photos early', async () => {
    await open({ early_look: true });
    expect(screen.getByText('The owner can see photos early to keep things safe.')).toBeTruthy();
  });

  it('shows a full group with no Join button', async () => {
    await open({ is_full: true });
    expect(screen.getByText('Owen Hall is full right now.')).toBeTruthy();
    expect(join()).toBeNull();
  });

  it.each([
    ['full', 'Owen Hall is full right now.'],
    ['removed', 'You can’t join this group.'],
  ])('answers a %s tap in the sheet', async (status, message) => {
    mockStatus = status;
    await open();
    await act(async () => { fireEvent.press(join()!); });
    expect(screen.getByText(message)).toBeTruthy();
    expect(join()).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('takes a member straight to the group', async () => {
    await open({ already_member: true, is_full: true });
    expect(screen.queryByText('Join Owen Hall?')).toBeNull();
    expect(navigate).toHaveBeenCalledWith('GroupDetail', { groupId: 'g-1' });
    expect(mockJoins).toHaveLength(0);
  });

  it('says so when no group has the code', async () => {
    mockPreview = null;
    await render(<JoinCapsuleConfirmHost />, { wrapper: AllProviders });
    await act(async () => { await joinGroupConfirm.request('nope'); });
    expect(screen.getByText('This invite doesn’t work')).toBeTruthy();
  });

  it('says it is the connection, and Try again shows the group without joining', async () => {
    mockFailures = 1;
    await open();
    expect(screen.getByText('Couldn’t load this invite')).toBeTruthy();
    expect(screen.getByText('Close')).toBeTruthy();
    mockHold = true;
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Try again' })); });
    // Up the whole time, on the skeleton: the scanner must not think it was closed.
    expect(joinGroupConfirm.get()).toMatchObject({ visible: true, code: 'owen' });
    expect(screen.getByLabelText('Looking up group…')).toBeTruthy();
    await act(async () => { mockHeld.owen(); });
    expect(screen.getByText('Join Owen Hall?')).toBeTruthy();
    expect(mockJoins).toHaveLength(0);
  });

  it('keeps the caller’s onOpen across a retry', async () => {
    mockFailures = 1;
    mockPreview = { ...mockRow };
    const onOpen = jest.fn();
    await render(<JoinCapsuleConfirmHost />, { wrapper: AllProviders });
    await act(async () => { await joinGroupConfirm.request('owen', onOpen); });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Try again' })); });
    await act(async () => { fireEvent.press(join()!); });
    expect(onOpen).toHaveBeenCalledWith('g-1');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('offers no retry when no group has the code', async () => {
    mockPreview = null;
    await render(<JoinCapsuleConfirmHost />, { wrapper: AllProviders });
    await act(async () => { await joinGroupConfirm.request('nope'); });
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByText('Close')).toBeTruthy();
  });

  it('does not join once signed out', async () => {
    await open();
    sessionStore.set(null as any);
    await act(async () => { fireEvent.press(join()!); });
    expect(mockJoins).toHaveLength(0);
    expect(joinGroupConfirm.get().code).toBeNull();
  });

  it('ignores a slow answer for an earlier link', async () => {
    mockPreview = { ...mockRow };
    mockHold = true;
    await render(<JoinCapsuleConfirmHost />, { wrapper: AllProviders });
    await act(async () => { joinGroupConfirm.request('slow'); joinGroupConfirm.request('owen'); });
    await act(async () => { mockHeld.owen(); });
    await act(async () => { mockHeld.slow(); });
    expect(screen.getByText('Join Owen Hall?')).toBeTruthy();
    expect(screen.queryByText('Join Old Hall?')).toBeNull();
  });

  it('keeps only one of the two sheets open, the later one', async () => {
    await open();
    await act(async () => { await joinCapsuleConfirm.request('cap-1'); });
    expect(screen.getByText('Beach trip')).toBeTruthy();
    expect(joinGroupConfirm.get().visible).toBe(false);
    await act(async () => { await joinGroupConfirm.request('owen'); });
    expect(screen.getByText('Join Owen Hall?')).toBeTruthy();
    expect(joinCapsuleConfirm.get().visible).toBe(false);
  });
});
