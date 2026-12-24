import React from 'react';
import { render, fireEvent, waitFor, screen, within } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import CapsuleDetailScreen from '../CapsuleDetailScreen';

// Regression test for: tapping a thumbnail inside MediaGalleryModal (reached
// by a long-press on a photo) never presented the full-screen viewer on iOS. RN presents a Modal from
// the view controller that owns its host view, so a viewer rendered as a
// SIBLING of the gallery presents from the screen's controller — already
// presenting the gallery (refused), or, if the gallery is closed in the same
// tap, still mid-dismiss (also refused). The viewer must instead render
// INSIDE the gallery's Modal so it presents from the gallery's controller.
//
// react-native's jest Modal mock renders its children when visible, so the
// nesting is directly observable: the viewer must be found within the
// gallery, and closing it must land back on the gallery.

const CAPSULE_ID = 'c1';
const OWNER_ID = 'owner-1';

const CAPSULE_ROW = {
  id: CAPSULE_ID,
  owner_id: OWNER_ID,
  title: 'Trip',
  description: '',
  status: 'unlocked',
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

const MEDIA_ROWS = [1, 2, 3, 4].map((n) => ({
  id: `m${n}`,
  storage_key: `c1/m${n}.jpg`,
  alt_storage_key: null,
  thumbnail_key: null,
  uploader_id: OWNER_ID,
  uploaded_at: `2025-06-0${n}T00:00:00.000Z`,
  media_type: 'photo',
  caption: null,
}));

const TABLE_ROWS: Record<string, any[]> = {
  capsules: [CAPSULE_ROW],
  capsule_members: MEMBER_ROWS,
  media: MEDIA_ROWS,
  users: [{ id: OWNER_ID, subscription_tier: 'free' }],
  blocked_users: [],
  superlative_categories: [],
  reactions: [],
};

const mockTableRows = TABLE_ROWS;

jest.mock('../../../lib/supabase', () => {
  function mockBuilder(table: string) {
    let single = false;
    const chain: any = {
      select: () => chain,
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
        resolve(single ? { data: rows[0] ?? null, error: null } : { data: rows, error: null });
      },
    };
    return chain;
  }

  return {
    supabase: {
      from: mockBuilder,
      rpc: jest.fn(() => Promise.resolve({ data: null, error: null })),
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

describe('CapsuleDetailScreen gallery -> viewer handoff', () => {
  beforeEach(() => {
    sessionStore.set({ user: { id: OWNER_ID } } as any);
  });

  it('opens the viewer nested inside the gallery modal, and closing it returns to the gallery', async () => {
    await render(
      <AllProviders>
        <CapsuleDetailScreen
          route={{ key: 'CapsuleDetail', name: 'CapsuleDetail', params: { capsuleId: CAPSULE_ID } } as any}
          navigation={makeNavigation()}
        />
      </AllProviders>,
    );

    // Wait for the photos, then open the gallery with a long-press.
    await waitFor(() => screen.getByTestId('capsule-thumb-0'));
    await fireEvent(screen.getByTestId('capsule-thumb-0'), 'longPress');

    const galleryThumb0 = await waitFor(() => screen.getByTestId('gallery-thumb-0'));
    await fireEvent.press(galleryThumb0);

    // The viewer opens INSIDE the gallery's Modal (a nested presentation),
    // not as a sibling of it.
    const gallery = screen.getByTestId('media-gallery');
    await waitFor(() => expect(within(gallery).getByTestId('media-viewer')).toBeVisible());
    // Exactly one viewer — the top-level slot stays empty while the gallery is open.
    expect(screen.getAllByTestId('media-viewer')).toHaveLength(1);

    // Closing the viewer lands back on the still-open gallery.
    await fireEvent.press(within(screen.getByTestId('media-viewer')).getByLabelText('Close'));
    await waitFor(() => expect(screen.queryByTestId('media-viewer')).toBeNull());
    expect(screen.getByTestId('media-gallery')).toBeVisible();
  });

  it('"Newest" flips the order instead of opening the gallery, and a tapped photo is still the right one', async () => {
    await render(
      <AllProviders>
        <CapsuleDetailScreen
          route={{ key: 'CapsuleDetail', name: 'CapsuleDetail', params: { capsuleId: CAPSULE_ID } } as any}
          navigation={makeNavigation()}
        />
      </AllProviders>,
    );
    // The mocked rows arrive as m1..m4, so m4 is last until the order flips.
    await waitFor(() => screen.getByTestId('capsule-thumb-0'));
    await fireEvent.press(screen.getByLabelText('Sorted by newest'));

    expect(screen.getByLabelText('Sorted by oldest')).toBeTruthy();
    expect(screen.queryByTestId('gallery-thumb-0')).toBeNull();

    await fireEvent.press(screen.getByTestId('capsule-thumb-0'));
    const viewer = await waitFor(() => screen.getByTestId('media-viewer'));
    // Neighbouring slides are mounted too, but the date in the top bar belongs to the current one.
    const day = (n: number) => new Date(MEDIA_ROWS[n - 1].uploaded_at)
      .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    expect(within(viewer).getByText(day(4))).toBeTruthy();
    expect(within(viewer).queryByText(day(1))).toBeNull();
  });
});
