import React from 'react';
import { act, render, fireEvent, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { blockStore } from '../../../lib/blocks';
import CapsuleDetailScreen from '../CapsuleDetailScreen';

// The capsule screen's side of Relive it: the white button, the Replay chip and
// what the player is handed.

const mockPlayer = jest.fn();
jest.mock('../../../components/relive/RelivePlayer', () => ({
  __esModule: true,
  default: (props: any) => {
    mockPlayer(props);
    const { Text: MockText } = require('react-native');
    return props.visible ? <MockText>player</MockText> : null;
  },
}));

const mockTables: Record<string, any[]> = {};
// Set to keep the photos on their way.
let mockSigning: Promise<void> | null = null;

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
      rpc: jest.fn((name: string) => Promise.resolve({ data: name === 'capsule_media_count' ? (mockTables.media ?? []).length : null, error: null })),
      storage: {
        from: () => ({
          createSignedUrls: async (keys: string[]) => {
            await mockSigning;
            return { data: keys.map(k => ({ signedUrl: `https://x/${k}` })), error: null };
          },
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
const media = (id: string, day: number) => ({
  id, storage_key: `c1/${id}`, alt_storage_key: null, thumbnail_key: `c1/${id}_t`,
  uploader_id: 'me', uploaded_at: `2026-01-0${day}T00:00:00.000Z`, media_type: 'photo', caption: null,
});
const stored = (state: object) => AsyncStorage.setItem('cap_relive:me:c1', JSON.stringify(state));
const player = () => mockPlayer.mock.lastCall![0];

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

beforeEach(async () => {
  jest.clearAllMocks();
  cache.clear();
  blockStore.clear();
  mockSigning = null;
  await AsyncStorage.clear();
  sessionStore.set({ user: { id: 'me' } } as any);
  mockTables.capsule_members = [{
    user_id: 'me', role: 'owner', joined_at: '2026-01-01T12:00:00.000Z', archived_at: null, checkin_at: null,
    users: { display_name: 'Me', avatar_url: null },
  }];
  // Newest first, as the query returns them.
  mockTables.media = [media('p3', 4), media('p2', 3), media('p1', 2)];
});

test('an opened capsule with photos offers Relive it, and plays oldest first from the title page', async () => {
  await open();
  await screen.findByTestId('capsule-thumb-0');
  expect(screen.queryByText('Vote on awards')).toBeNull();
  expect(screen.queryByLabelText('Replay')).toBeNull();
  // Relive it holds the button, so adding moves to the heading.
  expect(screen.getByLabelText('Add photos')).toBeTruthy();
  expect(screen.queryByText('player')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Relive it'));
  expect(screen.getByText('player')).toBeTruthy();
  expect(player().startPage).toBe(-1);
  expect(player().items.map((i: any) => i.id)).toEqual(['p1', 'p2', 'p3']);
  expect(player().waitLine).toBe('We waited 30 days to see these');
});

test('stopped partway: Keep going with the count, and it resumes there without moving while it plays', async () => {
  await stored({ at: { id: 'p2', index: 1 }, watched: false });
  await open();
  await screen.findByTestId('capsule-thumb-0');
  expect(screen.getByText('2 of 3')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Keep going, 2 of 3'));
  expect(player().startPage).toBe(1);
  await act(async () => player().onPage(2));
  expect(screen.getByLabelText('Keep going, 3 of 3')).toBeTruthy();
  expect(player().startPage).toBe(1);
});

test('reaching the end page hands the button back and adds Replay, which starts over', async () => {
  await open();
  await screen.findByTestId('capsule-thumb-0');
  await fireEvent.press(screen.getByLabelText('Relive it'));
  const normal = player().endAction.label;
  await act(async () => player().onPage(3));
  await act(async () => player().onClose());
  expect(screen.queryByText('player')).toBeNull();
  expect(screen.queryByLabelText('Relive it')).toBeNull();
  // The button, and no longer the heading too.
  expect(screen.getByText(normal)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Replay'));
  expect(player().visible).toBe(true);
  expect(player().startPage).toBe(-1);
  expect(JSON.parse((await AsyncStorage.getItem('cap_relive:me:c1'))!)).toEqual({ at: null, watched: true });
});

test('already watched: the normal button plus Replay', async () => {
  await stored({ at: null, watched: true });
  await open();
  await screen.findByTestId('capsule-thumb-0');
  expect(screen.getByLabelText('Replay')).toBeTruthy();
  expect(screen.queryByLabelText('Relive it')).toBeNull();
});

test('a locked capsule has none of it, even for an owner who can preview the photos', async () => {
  await open({ status: 'active', unlock_at: '2099-01-01T00:00:00.000Z' });
  await screen.findByTestId('capsule-thumb-0');
  expect(screen.queryByLabelText('Relive it')).toBeNull();
  expect(screen.queryByLabelText('Replay')).toBeNull();
  expect(mockPlayer).not.toHaveBeenCalled();
});

test('an opened capsule with no photos keeps the normal button', async () => {
  mockTables.media = [];
  await open();
  await screen.findByText('No memories yet');
  expect(screen.queryByLabelText('Relive it')).toBeNull();
  expect(screen.queryByLabelText('Replay')).toBeNull();
  expect(mockPlayer).not.toHaveBeenCalled();
});

test('photos that all disappear leave the player mounted, so it can close itself', async () => {
  mockTables.media = [{ ...media('p1', 2), uploader_id: 'them' }];
  await open();
  await screen.findByTestId('capsule-thumb-0');
  await fireEvent.press(screen.getByLabelText('Relive it'));
  // Blocking their only uploader empties the list.
  await act(async () => { await blockStore.block('them'); });
  expect(player().items).toEqual([]);
  expect(player().visible).toBe(true);
});

test('tapped before the photos are in: no vote button meanwhile, and it opens once they are', async () => {
  let signed!: () => void;
  mockSigning = new Promise(resolve => { signed = resolve; });
  await stored({ at: { id: 'p2', index: 1 }, watched: false });
  await open();
  await fireEvent.press(await screen.findByLabelText('Keep going'));
  expect(screen.queryByText('player')).toBeNull();
  await act(async () => signed());
  expect(await screen.findByText('player')).toBeTruthy();
  expect(player().startPage).toBe(1);
});
