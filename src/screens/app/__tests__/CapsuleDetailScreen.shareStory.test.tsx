import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import CapsuleDetailScreen from '../CapsuleDetailScreen';

// The share menu's way into sharing to a story: opened capsules with a photo,
// never a locked one, even for an owner who can already see the photos.

const mockShare = jest.fn();
jest.mock('../../../components/share/ShareStoryModal', () => ({
  __esModule: true,
  default: (props: any) => {
    mockShare(props);
    const { Text: MockText } = require('react-native');
    return props.visible ? <MockText>story screen</MockText> : null;
  },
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

const CAPSULE = {
  id: 'c1', owner_id: 'me', title: 'Trip', description: '', status: 'unlocked',
  unlock_at: '2026-01-31T12:00:00.000Z', unlock_mode: 'time', owner_preview_locked: false,
  contribution_lock_at: null, contribution_start_at: null, created_at: '2026-01-01T12:00:00.000Z',
  occasion: 'general', owner: { subscription_tier: 'free' },
};
const media = (id: string, media_type: 'photo' | 'video') => ({
  id, storage_key: `c1/${id}`, alt_storage_key: null, thumbnail_key: `c1/${id}_t`,
  uploader_id: 'me', uploaded_at: '2026-01-02T00:00:00.000Z', media_type, caption: null,
});

async function open(capsule: object = {}) {
  mockTables.capsules = [{ ...CAPSULE, ...capsule }];
  await render(
    <AllProviders>
      <CapsuleDetailScreen
        route={{ key: 'CapsuleDetail', name: 'CapsuleDetail', params: { capsuleId: 'c1' } } as any}
        navigation={{ navigate: jest.fn(), goBack: jest.fn(), setOptions: jest.fn(), addListener: jest.fn(() => jest.fn()), isFocused: () => true } as any}
      />
    </AllProviders>,
  );
  await screen.findAllByText('Trip');
}

beforeEach(() => {
  jest.clearAllMocks();
  cache.clear();
  sessionStore.set({ user: { id: 'me' } } as any);
  mockTables.capsule_members = [{
    user_id: 'me', role: 'owner', joined_at: '2026-01-01T12:00:00.000Z', archived_at: null, checkin_at: null,
    users: { display_name: 'Me', avatar_url: null },
  }];
  mockTables.media = [media('v1', 'video'), media('p1', 'photo')];
});

test('an opened capsule with a photo offers it, with photos only', async () => {
  await open();
  await screen.findByTestId('capsule-thumb-0');
  await fireEvent.press(screen.getByLabelText('Share'));
  await fireEvent.press(await screen.findByLabelText('Share to story'));
  expect(await screen.findByText('story screen')).toBeTruthy();
  const props = mockShare.mock.lastCall![0];
  expect(props.photos).toEqual([{
    id: 'p1', uploaderId: 'me',
    url: 'https://x/c1/p1', cacheKey: 'c1/p1:full',
    thumbUrl: 'https://x/c1/p1_t', thumbCacheKey: 'c1/p1:thumb',
  }]);
  expect(props.details).toEqual(expect.objectContaining({ title: 'Trip', photos: 1, people: 1 }));
  expect(props.words.line1).toBe('We waited 30 days');
  expect(props.award).toBeNull();
});

test('only videos: nothing to put on a card', async () => {
  mockTables.media = [media('v1', 'video')];
  await open();
  await screen.findByTestId('capsule-thumb-0');
  await fireEvent.press(screen.getByLabelText('Share'));
  expect(await screen.findByLabelText('Share link')).toBeTruthy();
  expect(screen.queryByLabelText('Share to story')).toBeNull();
});

test('a locked capsule has no way in, even for an owner who can preview it', async () => {
  await open({ status: 'active', unlock_at: '2099-01-01T00:00:00.000Z' });
  await screen.findByTestId('capsule-thumb-0');
  expect(screen.queryByLabelText('Share')).toBeNull();
  expect(screen.queryByLabelText('Share to story')).toBeNull();
  expect(mockShare).not.toHaveBeenCalled();
});
