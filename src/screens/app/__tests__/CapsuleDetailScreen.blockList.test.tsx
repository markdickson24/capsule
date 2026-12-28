import React from 'react';
import { render, waitFor, screen, act } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { blockStore } from '../../../lib/blocks';
import { cache } from '../../../lib/cache';
import CapsuleDetailScreen from '../CapsuleDetailScreen';

// Opening a capsule reads its media rows once: the mount refresh of an unchanged
// block list must not make the screen fetch them again.

const CAPSULE_ID = 'c1';
const OWNER_ID = 'owner-1';
const UPLOADER_ID = 'uploader-1';

const CAPSULE_ROW = {
  id: CAPSULE_ID,
  owner_id: OWNER_ID,
  title: 'Trip',
  description: '',
  status: 'unlocked', // avoids the locked/surprise-mode branch entirely
  unlock_at: '2026-01-01T00:00:00.000Z',
  unlock_mode: 'time',
  owner_preview_locked: false,
  contribution_lock_at: null,
  contribution_start_at: null,
  created_at: '2025-01-01T00:00:00.000Z',
  archived_at: null,
  occasion: 'general',
  superlative_voting_closes_at: null,
  superlative_voting_finalized_at: null,
  live_activity_enabled: false,
  owner: { subscription_tier: 'free' },
};

const MEMBER_ROWS = [
  {
    user_id: OWNER_ID,
    role: 'owner',
    joined_at: '2025-01-01T00:00:00.000Z',
    archived_at: null,
    checkin_at: null,
    live_activity_override: null,
    users: { display_name: 'Owner', avatar_url: null },
  },
];

const MEDIA_ROWS = [
  {
    id: 'm1',
    storage_key: 'c1/m1.jpg',
    alt_storage_key: null,
    thumbnail_key: null,
    uploader_id: UPLOADER_ID,
    uploaded_at: '2025-06-01T00:00:00.000Z',
    media_type: 'photo',
    caption: null,
  },
  {
    id: 'm2',
    storage_key: 'c1/m2.jpg',
    alt_storage_key: null,
    thumbnail_key: null,
    uploader_id: UPLOADER_ID,
    uploaded_at: '2025-06-02T00:00:00.000Z',
    media_type: 'photo',
    caption: null,
  },
];

const TABLE_ROWS: Record<string, any[]> = {
  capsules: [CAPSULE_ROW],
  capsule_members: MEMBER_ROWS,
  media: MEDIA_ROWS,
  users: [{ id: OWNER_ID, subscription_tier: 'free' }],
  blocked_users: [{ blocked_id: 'someone-blocked' }],
  superlative_categories: [],
  reactions: [],
};

// jest's hoisting rule requires any out-of-scope identifier referenced inside
// a jest.mock factory to be prefixed `mock` — hence mockTableRows here rather
// than closing over TABLE_ROWS directly.
const mockTableRows = TABLE_ROWS;

const mockReads: string[] = [];

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    let single = false;
    const chain: any = {
      select: () => { mockReads.push(table); return chain; },
      eq: () => chain,
      neq: () => chain,
      in: () => chain,
      is: () => chain,
      not: () => chain,
      filter: () => chain,
      order: () => chain,
      limit: () => chain,
      range: () => chain,
      single: () => { single = true; return chain; },
      maybeSingle: () => { single = true; return chain; },
      insert: () => chain,
      update: () => chain,
      delete: () => chain,
      then: (resolve: (v: any) => void) => {
        const rows = mockTableRows[table] ?? [];
        const answer = () =>
          resolve(single ? { data: rows[0] ?? null, error: null } : { data: rows, error: null });
        // As on a phone: the small block list is back before the media rows are.
        if (table === 'media') setTimeout(answer, 30);
        else answer();
      },
    };
    return chain;
  }

  return {
    supabase: {
      from: mockBuilder,
      rpc: jest.fn((name: string) =>
        Promise.resolve({ data: name === 'capsule_media_count' ? 3 : null, error: null }),
      ),
      storage: {
        from: () => ({
          createSignedUrls: jest.fn((keys: string[]) =>
            Promise.resolve({
              data: keys.map((k) => ({ signedUrl: `https://example.com/signed/${k}` })),
              error: null,
            }),
          ),
          remove: jest.fn(() => Promise.resolve({ data: null, error: null })),
        }),
      },
      channel: jest.fn(() => ({
        on: jest.fn().mockReturnThis(),
        subscribe: jest.fn().mockReturnThis(),
      })),
      removeChannel: jest.fn(),
      auth: {
        getSession: jest.fn(() => Promise.resolve({ data: { session: null }, error: null })),
        getUser: jest.fn(() => Promise.resolve({ data: { user: null }, error: null })),
        onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
      },
    },
    getFreshAccessToken: jest.fn(() => Promise.resolve('test-token')),
    getFreshSession: jest.fn(() => Promise.resolve({ accessToken: 'test-token', userId: OWNER_ID })),
  };
});

function makeNavigation() {
  return {
    navigate: jest.fn(),
    goBack: jest.fn(),
    setOptions: jest.fn(),
    addListener: jest.fn(() => jest.fn()),
    isFocused: jest.fn(() => true),
  } as any;
}

const reads = (table: string) => mockReads.filter(t => t === table).length;
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 100)); });

describe('CapsuleDetailScreen with a block list', () => {
  beforeEach(async () => {
    sessionStore.set({ user: { id: OWNER_ID } } as any);
    // Already loaded, as useAuth leaves it at sign-in.
    await blockStore.refresh();
    cache.clear();
    mockReads.length = 0;
  });

  it('reads the media rows once per open, and again after a real block', async () => {
    for (const open of [1, 2]) {
      const view = await render(
        <AllProviders>
          <CapsuleDetailScreen
            route={{ key: 'CapsuleDetail', name: 'CapsuleDetail', params: { capsuleId: CAPSULE_ID } } as any}
            navigation={makeNavigation()}
          />
        </AllProviders>,
      );
      await waitFor(() => expect(screen.getByTestId('capsule-thumb-1')).toBeTruthy());
      await settle();
      expect(reads('blocked_users')).toBe(open); // the mount refresh did run
      expect(reads('media')).toBe(open);
      if (open === 1) {
        await view.unmount();
        cache.clear();
      }
    }

    // Blocking the uploader refetches and hides their photos.
    cache.clear();
    await act(async () => { await blockStore.block(UPLOADER_ID); });
    await settle();
    expect(reads('media')).toBe(3);
    await waitFor(() => expect(screen.queryByTestId('capsule-thumb-0')).toBeNull());
  });
});
