import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import HomeScreen from '../HomeScreen';

// Home wiring: a locked capsule reaches the tray, hero and list; its long-press
// menu offers Edit to the owner only while locked; a proximity capsule never
// shows its placeholder unlock_at; an invite shows its Join ring.
const mockUserId = 'user-1';
const mockHour = 3600_000;

function mockRow(id: string, over: object) {
  return {
    capsule_id: id, archived_at: null, role: 'owner',
    capsules: {
      id, owner_id: mockUserId, title: id, description: null, status: 'active',
      unlock_at: new Date(Date.now() + 52 * mockHour).toISOString(), unlock_mode: 'time',
      contribution_start_at: null, contribution_lock_at: null,
      created_at: new Date(Date.now() - 100 * mockHour).toISOString(),
      unlocked_at: null, owner_preview_locked: true,
      owner: { subscription_tier: 'free' }, capsule_members: [],
      ...over,
    },
  };
}

let mockNoCapsules = false;

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    let pending = false;
    const chain: any = {
      is: (col: string) => { if (col === 'joined_at') pending = true; return chain; },
      then: (resolve: (v: any) => void) => {
        if (table !== 'capsule_members') { resolve({ data: [], error: null }); return; }
        if (mockNoCapsules) { resolve({ data: [], error: null }); return; }
        resolve({
          error: null,
          data: pending
            ? [{ capsule_id: 'inv', capsules: { id: 'inv', title: 'Party', owner_id: 'ava', owner: { id: 'ava', display_name: 'Ava Lee' } } }]
            : [mockRow('Wedding', {}), mockRow('Big Sur', { unlock_mode: 'proximity' }), mockRow('Tahoe', { status: 'unlocked' }),
               mockRow('Tonight', { unlock_at: new Date(Date.now() - 1000).toISOString() })],
        });
      },
    };
    for (const m of ['select', 'eq', 'neq', 'in', 'not', 'or', 'order', 'limit']) chain[m] = () => chain;
    chain.single = chain.maybeSingle = () => ({ then: (r: any) => r({ data: null, error: null }) });
    return chain;
  }
  return {
    supabase: {
      from: (table: string) => mockBuilder(table),
      rpc: () => Promise.resolve({ data: 86, error: null }),
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
      storage: { from: () => ({ createSignedUrls: () => Promise.resolve({ data: [], error: null }) }) },
    },
  };
});

test('locked, proximity, opened and invited capsules render, and long-press opens the menu', async () => {
  cache.clear();
  sessionStore.set({ user: { id: mockUserId } } as any);
  await render(<HomeScreen />, { wrapper: AllProviders });

  // By label: the hero and rows hide their inner text from accessibility and
  // carry one combined label instead.
  await screen.findByLabelText(/^Wedding, Locked · 86 memories inside, Opens in 2 days/);
  expect(screen.getByLabelText('Ava’s invite to Party, Join')).toBeTruthy();
  expect(screen.getByLabelText('Big Sur, Together')).toBeTruthy();

  // Past its date but not yet flipped by the cron: no "OPENS IN" above it.
  // Only Wedding has that label.
  expect(screen.getByLabelText(/^Tonight, Locked · 86 memories inside, Opening…/)).toBeTruthy();
  expect(screen.getAllByText('OPENS IN', { includeHiddenElements: true })).toHaveLength(1);

  await fireEvent(screen.getByLabelText(/^Wedding, Opens in 2 days/), 'longPress');
  expect(await screen.findByText('Archive')).toBeTruthy();
  expect(screen.getByText('Edit capsule')).toBeTruthy();
  // The scrim and the sheet's × are both "Close"; the × comes last.
  await fireEvent.press(screen.getAllByLabelText('Close').at(-1)!);

  await fireEvent(screen.getByLabelText(/^Tahoe, Opened [A-Z]/), 'longPress');
  expect(await screen.findByText('Archive')).toBeTruthy();
  expect(screen.queryByText('Edit capsule')).toBeNull();
});

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: mockNavigate }),
}));

test('the + button fans out a menu, and an item closes it before navigating', async () => {
  cache.clear();
  sessionStore.set({ user: { id: mockUserId } } as any);
  await render(<HomeScreen />, { wrapper: AllProviders });
  await screen.findByLabelText(/^Wedding, Locked/);

  expect(screen.queryByLabelText('New group')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Create'));
  expect(await screen.findByLabelText('New capsule')).toBeTruthy();
  expect(screen.getByLabelText('Scan QR code')).toBeTruthy();
  expect(mockNavigate).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByLabelText('New group'));
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('CreateGroup'));
  expect(screen.queryByLabelText('New group')).toBeNull();
});

test('the sort button reorders the rows and its label follows every tap', async () => {
  cache.clear();
  sessionStore.set({ user: { id: mockUserId } } as any);
  await render(<HomeScreen />, { wrapper: AllProviders });
  await screen.findByLabelText(/^Wedding, Locked/);
  // Rows end in "N people"; rings and hero cards don't.
  const order = () => screen.getAllByLabelText(/, \d+ (person|people)$/).map(n => String(n.props.accessibilityLabel).split(',')[0]);

  const newest = order();
  await fireEvent.press(screen.getByLabelText('Sorted by date created'));
  expect(screen.getByText('Soonest')).toBeTruthy();
  const soonest = order();
  expect(soonest).toEqual(['Tonight', 'Wedding', 'Big Sur', 'Tahoe']);
  expect(newest).not.toEqual(soonest);

  await fireEvent.press(screen.getByLabelText('Sorted by soonest'));
  expect(screen.getByText('Created')).toBeTruthy();
  expect(order()).toEqual(newest);
});

test('with no capsules, Home offers to make the first one', async () => {
  cache.clear();
  sessionStore.set({ user: { id: mockUserId } } as any);
  mockNoCapsules = true;
  await render(<HomeScreen />, { wrapper: AllProviders });
  expect(await screen.findByText('Make your first capsule')).toBeTruthy();
  expect(screen.getByLabelText('New capsule')).toBeTruthy();
  mockNoCapsules = false;
});
