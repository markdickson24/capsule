import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { toast } from '../../../lib/toast';
import { supabase } from '../../../lib/supabase';
import CapsuleDetailScreen from '../CapsuleDetailScreen';

// A capsule that was archived or deleted must not keep its countdown on the Lock Screen.

const mockEnd = jest.fn();
jest.mock('../../../hooks/useLiveActivities', () => ({ endCapsuleLiveActivity: (id: string) => mockEnd(id) }));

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
const rpc = supabase.rpc as jest.Mock;

async function open() {
  await render(
    <AllProviders>
      <CapsuleDetailScreen
        route={{ key: 'CapsuleDetail', name: 'CapsuleDetail', params: { capsuleId: 'c1' } } as any}
        navigation={{ navigate, goBack: jest.fn(), reset: jest.fn(), setOptions: jest.fn(), addListener: jest.fn(() => jest.fn()), isFocused: () => true } as any}
      />
    </AllProviders>,
  );
  await screen.findByTestId('capsule-thumb-0');
}

beforeEach(() => {
  jest.clearAllMocks();
  cache.clear();
  toast.clear();
  sessionStore.set({ user: { id: 'me' } } as any);
  mockTables.capsules = [CAPSULE];
  mockTables.capsule_members = [{
    user_id: 'me', role: 'owner', joined_at: '2026-01-01T12:00:00.000Z', archived_at: null, checkin_at: null,
    users: { display_name: 'Me', avatar_url: null },
  }];
  mockTables.media = [media('a', { alt_storage_key: 'c1/a2.jpg' }), media('b')];
});

async function menu(label: string) {
  await fireEvent.press(screen.getByLabelText('More options'));
  await fireEvent.press(await screen.findByLabelText(new RegExp(`^${label}`)));
}

test('archiving ends the countdown, and undoing it does not', async () => {
  await open();
  await menu('Archive');
  await waitFor(() => expect(mockEnd).toHaveBeenCalledWith('c1'), { timeout: 3000 });
  mockEnd.mockClear();
  toast.get()!.action!.onPress();
  await waitFor(() => expect(toast.get()?.message).toBe('Restored'));
  expect(mockEnd).not.toHaveBeenCalled();
});

test('a refused archive leaves the countdown', async () => {
  await open();
  rpc.mockImplementation(() => Promise.resolve({ data: null, error: { message: 'no' } }));
  await menu('Archive');
  await waitFor(() => expect(toast.get()?.message).toMatch(/Couldn't archive/), { timeout: 3000 });
  expect(mockEnd).not.toHaveBeenCalled();
});
