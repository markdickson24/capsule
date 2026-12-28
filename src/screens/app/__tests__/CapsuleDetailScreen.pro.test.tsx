import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { limitSheet } from '../../../lib/limitSheet';
import { toast } from '../../../lib/toast';
import CapsuleDetailScreen from '../CapsuleDetailScreen';

// Export, and the free caps just after buying Pro: the capsule still carries
// the owner's 'free' tier from the server while the phone already knows better.

let mockPlan = { isPro: false, loading: false };
jest.mock('../../../hooks/useEntitlements', () => ({ useEntitlements: () => mockPlan }));

const mockExport = jest.fn();
jest.mock('../../../lib/exportCapsule', () => ({
  isExportSupported: () => true,
  exportCapsule: (opts: any) => mockExport(opts),
}));

const mockPick = jest.fn();
jest.mock('../../../lib/pickMedia', () => ({ pickMedia: () => mockPick() }));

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
const media = (id: string, over: object = {}) => ({
  id, storage_key: `c1/${id}.jpg`, alt_storage_key: null, thumbnail_key: null,
  uploader_id: 'me', uploaded_at: '2026-01-02T00:00:00.000Z', media_type: 'photo', caption: null, ...over,
});
const navigate = jest.fn();

async function open() {
  await render(
    <AllProviders>
      <CapsuleDetailScreen
        route={{ key: 'CapsuleDetail', name: 'CapsuleDetail', params: { capsuleId: 'c1' } } as any}
        navigation={{ navigate, goBack: jest.fn(), setOptions: jest.fn(), addListener: jest.fn(() => jest.fn()), isFocused: () => true } as any}
      />
    </AllProviders>,
  );
  await screen.findByTestId('capsule-thumb-0');
}
async function tapExport() {
  await fireEvent.press(screen.getByLabelText('Share'));
  await fireEvent.press(await screen.findByLabelText(/^Export/));
}

beforeEach(() => {
  jest.clearAllMocks();
  cache.clear();
  toast.clear();
  limitSheet.hide();
  mockPlan = { isPro: false, loading: false };
  mockExport.mockResolvedValue({ missing: 0 });
  sessionStore.set({ user: { id: 'me' } } as any);
  mockTables.capsules = [CAPSULE];
  mockTables.capsule_members = [{
    user_id: 'me', role: 'owner', joined_at: '2026-01-01T12:00:00.000Z', archived_at: null, checkin_at: null,
    users: { display_name: 'Me', avatar_url: null },
  }];
  mockTables.media = [media('a', { alt_storage_key: 'c1/a2.jpg' }), media('b')];
});

test('a purchase the server has not mirrored yet can export, dual shots included', async () => {
  mockPlan = { isPro: true, loading: false };
  mockExport.mockResolvedValue({ missing: 1 });
  await open();
  await tapExport();
  await waitFor(() => expect(mockExport).toHaveBeenCalled());
  expect(mockExport.mock.lastCall[0].files).toEqual([
    { key: 'c1/a.jpg', filename: '001.jpg' },
    { key: 'c1/a2.jpg', filename: '001-b.jpg' },
    { key: 'c1/b.jpg', filename: '002.jpg' },
  ]);
  expect(limitSheet.get()).toBeNull();
  await waitFor(() => expect(toast.get()?.message).toMatch(/^1 item couldn't be downloaded/));
});

test('a free owner is offered the upgrade instead', async () => {
  await open();
  await tapExport();
  await waitFor(() => expect(limitSheet.get()?.actions[0].label).toBe('Upgrade to Capsule Pro'));
  expect(mockExport).not.toHaveBeenCalled();
});

test.each([
  ['just bought', { isPro: true, loading: false }, 'Finishing your purchase'],
  ['plan unknown', { isPro: false, loading: true }, 'Checking your plan'],
  ['free', { isPro: false, loading: false }, 'This capsule is full'],
])('a full capsule, %s', async (_, plan, title) => {
  mockPlan = plan;
  mockTables.media = Array.from({ length: 20 }, (_x, i) => media(`m${i}`));
  mockPick.mockResolvedValue([{ uri: 'file://x.jpg', mediaType: 'photo' }]);
  await open();
  await fireEvent.press(screen.getByLabelText('Add photos'));
  await fireEvent.press(await screen.findByLabelText('Camera roll'));
  await waitFor(() => expect(limitSheet.get()?.title).toBe(title));
  expect(limitSheet.get()!.actions.some(a => /Upgrade/.test(a.label))).toBe(title === 'This capsule is full');
  expect(navigate).not.toHaveBeenCalled();
});

test('a Pro owner at the Pro limit is not offered Pro', async () => {
  mockTables.capsules = [{ ...CAPSULE, owner: { subscription_tier: 'pro' } }];
  mockTables.media = Array.from({ length: 999 }, (_x, i) => media(`m${i}`));
  mockPick.mockResolvedValue(['x', 'y'].map(n => ({ uri: `file://${n}.jpg`, mediaType: 'photo' })));
  await open();
  await fireEvent.press(screen.getByLabelText('Add photos'));
  await fireEvent.press(await screen.findByLabelText('Camera roll'));
  await waitFor(() => expect(toast.get()?.message).toBe('This capsule is full.'));
  expect(limitSheet.get()).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
});
