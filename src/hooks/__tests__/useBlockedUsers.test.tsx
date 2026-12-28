import React, { useLayoutEffect } from 'react';
import { Text } from 'react-native';
import { render, screen, act } from '@testing-library/react-native';
import { sessionStore } from '../../lib/sessionStore';
import { blockStore } from '../../lib/blocks';
import { useBlockedUsers } from '../useBlockedUsers';

// What the blocked_users table answers with; `mockHold` delays one select.
let mockRows: string[] = [];
let mockWriteError: { message: string; code?: string } | null = null;
let mockHold: Promise<void> | null = null;

jest.mock('../../lib/supabase', () => {
  function mockBuilder() {
    let op = 'select';
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      insert: () => { op = 'insert'; return chain; },
      delete: () => { op = 'delete'; return chain; },
      then: (resolve: (v: any) => void) => {
        if (op !== 'select') return resolve({ error: mockWriteError });
        const data = mockRows.map(blocked_id => ({ blocked_id }));
        const wait = mockHold ?? Promise.resolve();
        mockHold = null;
        wait.then(() => resolve({ data, error: null }));
      },
    };
    return chain;
  }
  return { supabase: { from: mockBuilder } };
});

const signIn = (id: string) => sessionStore.set({ user: { id } } as any);

const listener = jest.fn();
let unsubscribe: () => void;
beforeEach(() => {
  signIn('me');
  mockRows = [];
  mockWriteError = null;
  mockHold = null;
  blockStore.clear();
  listener.mockClear();
  unsubscribe = blockStore.subscribe(listener);
});
afterEach(() => unsubscribe());

/** Makes the next select wait until the returned function is called. */
function holdSelect() {
  let release!: () => void;
  mockHold = new Promise<void>(r => { release = r; });
  return release;
}

describe('blockStore.refresh', () => {
  it('stays quiet and keeps the same Set when the ids are the same, in any order', async () => {
    mockRows = ['a', 'b'];
    await blockStore.refresh();
    expect(listener).toHaveBeenCalledTimes(1);
    const first = blockStore.get();

    mockRows = ['b', 'a'];
    await blockStore.refresh();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(blockStore.get()).toBe(first);
  });

  it('notifies when an id is added, swapped or removed', async () => {
    for (const rows of [['a'], ['a', 'b'], ['a', 'c'], []]) {
      mockRows = rows;
      listener.mockClear();
      await blockStore.refresh();
      expect(listener).toHaveBeenCalledTimes(1);
      expect([...blockStore.get()]).toEqual(rows);
    }
  });

  it('notifies on block, unblock, their rollbacks and clear', async () => {
    await blockStore.block('a');
    await blockStore.unblock('a');
    expect(listener).toHaveBeenCalledTimes(2);

    mockWriteError = { message: 'no' };
    await blockStore.block('b');
    expect(listener).toHaveBeenCalledTimes(4);
    expect(blockStore.has('b')).toBe(false);
    await blockStore.unblock('c');
    expect(listener).toHaveBeenCalledTimes(6);
    expect(blockStore.has('c')).toBe(true);

    blockStore.clear();
    expect(listener).toHaveBeenCalledTimes(7);
  });

  it('notifies when another account signs in with a different list', async () => {
    mockRows = ['a'];
    await blockStore.refresh();
    signIn('other');
    mockRows = ['z'];
    await blockStore.refresh();
    expect(listener).toHaveBeenCalledTimes(2);
    expect([...blockStore.get()]).toEqual(['z']);
  });

  it('drops a response that lands after another account signed in', async () => {
    mockRows = ['mine'];
    const release = holdSelect();
    const stale = blockStore.refresh();

    signIn('other');
    mockRows = ['theirs'];
    await blockStore.refresh();
    listener.mockClear();

    release();
    await stale;
    expect([...blockStore.get()]).toEqual(['theirs']);
    expect(listener).not.toHaveBeenCalled();
  });

  it('drops a response that lands after sign-out', async () => {
    mockRows = ['mine'];
    const release = holdSelect();
    const stale = blockStore.refresh();
    sessionStore.set(null);
    blockStore.clear();
    release();
    await stale;
    expect(blockStore.get().size).toBe(0);
  });
});

describe('useBlockedUsers', () => {
  let renders = 0;
  let seen: ReadonlySet<string>;
  function Probe({ onLayout }: { onLayout?: () => void }) {
    seen = useBlockedUsers();
    renders++;
    useLayoutEffect(() => { onLayout?.(); }, []);
    return <Text>{[...seen].join(',')}</Text>;
  }
  beforeEach(() => { renders = 0; });

  it("hands out the store's Set and does not re-render on an unchanged refresh", async () => {
    mockRows = ['a'];
    await blockStore.refresh();
    await render(<Probe />);
    expect(seen).toBe(blockStore.get());
    expect(renders).toBe(1);

    await act(async () => { await blockStore.refresh(); });
    expect(renders).toBe(1);

    mockRows = ['a', 'b'];
    await act(async () => { await blockStore.refresh(); });
    expect(screen.getByText('a,b')).toBeTruthy();
    expect(seen).toBe(blockStore.get());
  });

  it('picks up a change made between its render and its subscription', async () => {
    mockRows = ['late'];
    // Layout effects run before the hook's own effect subscribes. The server
    // agrees with the store by then, so the mount refresh notifies nobody.
    await render(<Probe onLayout={() => { blockStore.block('late'); }} />);
    expect(screen.getByText('late')).toBeTruthy();
  });
});
