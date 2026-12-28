import React from 'react';
import { render, fireEvent, waitFor, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { removeGroupPerson, removeGroupPhoto } from '../../../lib/moderateGroup';
import CapsuleDetailScreen from '../CapsuleDetailScreen';

// Who sees photos before a capsule opens. The rows are handed to every viewer
// here, the worst case, so it is the screen's own rule being tested.

jest.mock('../../../lib/moderateGroup', () => ({
  removeGroupPhoto: jest.fn(() => Promise.resolve(true)),
  removeGroupPerson: jest.fn(() => Promise.resolve(true)),
}));

const mockTables: Record<string, any[]> = {};

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    let single = false;
    const chain: any = new Proxy({}, {
      get: (_, key) => {
        if (key === 'then') {
          return (resolve: (v: any) => void) => {
            const rows = mockTables[table] ?? [];
            resolve({ data: single ? rows[0] ?? null : rows, error: null });
          };
        }
        return () => { if (key === 'single' || key === 'maybeSingle') single = true; return chain; };
      },
    });
    return chain;
  }
  const channel: any = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: mockBuilder,
      rpc: jest.fn((name: string) => Promise.resolve({ data: name === 'capsule_media_count' ? 2 : null, error: null })),
      storage: {
        from: () => ({
          createSignedUrls: (keys: string[]) =>
            Promise.resolve({ data: keys.map(k => ({ signedUrl: `https://x/${k}` })), error: null }),
        }),
      },
      channel: () => channel,
      removeChannel: jest.fn(),
      auth: {
        getSession: () => Promise.resolve({ data: { session: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: jest.fn() } } }),
      },
    },
    getFreshAccessToken: jest.fn(),
    getFreshSession: jest.fn(),
  };
});

const GROUP = { created_by: 'owner', name: 'Owen Hall', owner_early_look: true, member_limit: 200, photo_limit: 3000 };
const CAPSULE = {
  id: 'c1', owner_id: 'owner', title: 'This week', description: '', status: 'active',
  unlock_at: '2099-01-01T00:00:00.000Z', unlock_mode: 'time', owner_preview_locked: true,
  contribution_lock_at: null, contribution_start_at: null, created_at: '2026-01-01T00:00:00.000Z',
  occasion: 'general', from_schedule: true, group_id: 'g', group: GROUP,
  owner: { subscription_tier: 'pro' },
};
const member = (user_id: string, role: string, name: string) => ({
  user_id, role, joined_at: '2026-01-01T00:00:00.000Z', archived_at: null, checkin_at: null,
  users: { display_name: name, avatar_url: null },
});
const photo = (id: string, uploader_id: string) => ({
  id, storage_key: `c1/${id}.jpg`, alt_storage_key: null, thumbnail_key: `c1/${id}_t.jpg`,
  uploader_id, uploaded_at: '2026-06-01T00:00:00.000Z', media_type: 'photo', caption: null,
});

async function open(userId: string, capsule: object = {}) {
  sessionStore.set({ user: { id: userId } } as any);
  mockTables.capsules = [{ ...CAPSULE, ...capsule }];
  await render(
    <AllProviders>
      <CapsuleDetailScreen
        route={{ key: 'CapsuleDetail', name: 'CapsuleDetail', params: { capsuleId: 'c1' } } as any}
        navigation={{ navigate: jest.fn(), goBack: jest.fn(), setOptions: jest.fn(), addListener: jest.fn(() => jest.fn()), isFocused: () => true } as any}
      />
    </AllProviders>,
  );
}

async function openViewer(index = 0) {
  await fireEvent.press(await screen.findByTestId(`capsule-thumb-${index}`));
  await screen.findByTestId('media-viewer');
}

beforeEach(() => {
  jest.clearAllMocks();
  cache.clear();
  mockTables.capsule_members = [member('owner', 'owner', 'Sam'), member('jordan', 'contributor', 'Jordan')];
  mockTables.media = [photo('m1', 'jordan'), photo('m2', 'owner')];
});

test('early look shows the photos and says only the owner can see them', async () => {
  await open('owner');
  expect(await screen.findByTestId('capsule-thumb-0')).toBeTruthy();
  expect(screen.getByText('Only you can see these')).toBeTruthy();
  expect(screen.queryByTestId('locked-tile-0')).toBeNull();
});

test.each([
  ['a member of the same capsule', 'jordan', {}],
  ['the owner with early look off', 'owner', { group: { ...GROUP, owner_early_look: false } }],
  ['an owner who did not make the group', 'owner', { group: { ...GROUP, created_by: 'someone' } }],
  ['a normal surprise capsule’s owner', 'owner', { from_schedule: false, group_id: null, group: null }],
])('%s sees the locked view', async (_, userId, capsule) => {
  await open(userId, capsule);
  expect(await screen.findByTestId('locked-tile-0')).toBeTruthy();
  expect(screen.queryByTestId('capsule-thumb-0')).toBeNull();
  expect(screen.queryByText(/Only you can see these/)).toBeNull();
});

test('nothing else is switched on early: no reactions, no saving', async () => {
  await open('owner');
  await openViewer();
  expect(screen.queryByLabelText('Save to Photos')).toBeNull();
  expect(screen.queryByLabelText('Add reaction')).toBeNull();
  expect(screen.getByLabelText('Remove')).toBeTruthy();
});

test('removing a photo asks first, then drops it', async () => {
  await open('owner');
  await openViewer();
  await fireEvent.press(screen.getByLabelText('Remove'));
  expect(await screen.findByText('Remove Jordan from Owen Hall')).toBeTruthy();
  expect(screen.getByText('Also removes their photos this week. They can’t rejoin with the poster.')).toBeTruthy();
  expect(screen.getByText('They won’t be told')).toBeTruthy();

  await fireEvent.press(screen.getByLabelText(/^Remove photo/));
  expect(removeGroupPhoto).not.toHaveBeenCalled();
  mockTables.media = [photo('m2', 'owner')];
  await fireEvent.press(screen.getByLabelText('Remove photo'));
  expect(removeGroupPhoto).toHaveBeenCalledWith(expect.objectContaining({
    id: 'm1', capsule_id: 'c1', storage_key: 'c1/m1.jpg', thumbnail_key: 'c1/m1_t.jpg',
  }));
  // Gone from the grid; the viewer stays on what is left.
  await waitFor(() => expect(screen.queryByTestId('capsule-thumb-1')).toBeNull());
  expect(screen.getByText('1 of 1')).toBeTruthy();
});

test('removing a person asks first, then drops their photos', async () => {
  await open('owner');
  await openViewer();
  await fireEvent.press(screen.getByLabelText('Remove'));
  await fireEvent.press(await screen.findByLabelText(/^Remove Jordan from Owen Hall/));
  expect(removeGroupPerson).not.toHaveBeenCalled();
  mockTables.media = [photo('m2', 'owner')];
  mockTables.capsule_members = [member('owner', 'owner', 'Sam')];
  await fireEvent.press(screen.getByLabelText('Remove Jordan'));
  expect(removeGroupPerson).toHaveBeenCalledWith('g', 'c1', 'jordan');
  await waitFor(() => expect(screen.queryByTestId('capsule-thumb-1')).toBeNull());
});

test('your own photo can be removed, you cannot', async () => {
  await open('owner');
  await openViewer(1);
  await fireEvent.press(screen.getByLabelText('Remove'));
  expect(await screen.findByLabelText('Remove photo')).toBeTruthy();
  expect(screen.queryByText(/from Owen Hall/)).toBeNull();
});

test('once opened, a photo can still be taken down but nobody removed', async () => {
  await open('owner', { status: 'unlocked' });
  await openViewer();
  expect(screen.getByLabelText('Save to Photos')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Remove'));
  expect(await screen.findByLabelText(/^Remove photo/)).toBeTruthy();
  expect(screen.queryByText(/from Owen Hall/)).toBeNull();
});

test.each([
  ['a normal opened capsule', 'owner', { from_schedule: false, group: null }],
  ['an opened week, for a member', 'jordan', {}],
  ['a group without early look', 'owner', { group: { ...GROUP, owner_early_look: false } }],
])('%s offers no removal', async (_, userId, capsule) => {
  await open(userId, { status: 'unlocked', ...capsule });
  await openViewer();
  expect(screen.queryByLabelText('Remove')).toBeNull();
});
