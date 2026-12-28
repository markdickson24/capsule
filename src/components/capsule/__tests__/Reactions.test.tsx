import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { ReactionsBar, useReactions } from '../Reactions';

let mockRows: any[] = [];
let mockInsertError: any = null;
const mockInsert = jest.fn();
const mockUpdate = jest.fn();
const mockDelete = jest.fn();

jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    from: () => {
      const mockRead: any = {
        select: () => mockRead,
        eq: () => mockRead,
        single: () => Promise.resolve({ data: null, error: null }),
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        in: () => mockRead,
        order: () => mockRead,
        range: () => Promise.resolve({ data: mockRows, error: null }),
        insert: (row: any) => { mockInsert(row); return Promise.resolve({ error: mockInsertError }); },
        update: (patch: any) => ({ eq: (_: string, id: string) => { mockUpdate(patch, id); return { select: () => Promise.resolve({ data: [{ id }], error: null }) }; } }),
        delete: () => ({ eq: (_: string, id: string) => { mockDelete(id); return Promise.resolve({ error: null }); } }),
      };
      return mockRead;
    },
  },
}));

// The native random source returns nothing under jest.
jest.mock('../../../lib/uuid', () => ({ randomUUID: () => 'client-id' }));

const ITEMS = [{ id: 'm1' }];
const row = (id: string, user_id: string, emoji: string) => ({ id, media_id: 'm1', user_id, emoji });

function Bar(rest: { pickerOpen?: boolean; onPickerOpen?: (o: boolean) => void }) {
  const r = useReactions(ITEMS);
  return (
    <ReactionsBar mediaId="m1" currentUserId="me" reactions={r.reactions}
      onAdd={r.addReaction} onRemove={r.removeReaction} {...rest} />
  );
}
const show = (el: React.ReactElement) => render(<AllProviders>{el}</AllProviders>);

beforeEach(() => {
  mockRows = [];
  mockInsertError = null;
  jest.clearAllMocks();
  sessionStore.set({ user: { id: 'me' } } as any);
});

test('renders the counts and marks which pill is mine', async () => {
  mockRows = [row('a', 'me', '❤️'), row('b', 'sam', '❤️'), row('c', 'sam', '🔥')];
  await show(<Bar />);
  expect(await screen.findByLabelText('❤️ 2, tap to remove yours')).toBeTruthy();
  expect(screen.getByLabelText('🔥 1, tap to react')).toBeTruthy();
});

test('choosing from the picker inserts one row with a client id', async () => {
  await show(<Bar />);
  await fireEvent.press(screen.getByLabelText('Add reaction'));
  await fireEvent.press(screen.getByLabelText('React with 😂'));
  expect(mockInsert).toHaveBeenCalledTimes(1);
  expect(mockInsert).toHaveBeenCalledWith({ id: 'client-id', media_id: 'm1', emoji: '😂', user_id: 'me' });
  expect(screen.getByLabelText('😂 1, tap to remove yours')).toBeTruthy();
  expect(screen.queryByLabelText('React with 🔥')).toBeNull();
});

test('tapping my own pill deletes it', async () => {
  mockRows = [row('a', 'me', '❤️')];
  await show(<Bar />);
  await fireEvent.press(await screen.findByLabelText('❤️ 1, tap to remove yours'));
  expect(mockDelete).toHaveBeenCalledWith('a');
  expect(screen.queryByText('❤️')).toBeNull();
});

test('another emoji when I already reacted updates rather than inserts', async () => {
  mockRows = [row('a', 'me', '❤️')];
  await show(<Bar />);
  await screen.findByLabelText('❤️ 1, tap to remove yours');
  await fireEvent.press(screen.getByLabelText('Add reaction'));
  await fireEvent.press(screen.getByLabelText('React with 🔥'));
  expect(mockUpdate).toHaveBeenCalledWith({ emoji: '🔥' }, 'a');
  expect(mockInsert).not.toHaveBeenCalled();
  expect(screen.getByLabelText('🔥 1, tap to remove yours')).toBeTruthy();
});

test('an insert error rolls the reaction back', async () => {
  mockInsertError = { message: 'nope' };
  await show(<Bar />);
  await fireEvent.press(screen.getByLabelText('Add reaction'));
  await fireEvent.press(screen.getByLabelText('React with 😂'));
  await waitFor(() => expect(screen.queryByText('😂')).toBeNull());
  expect(mockInsert).toHaveBeenCalledTimes(1);
});

test('a controlled picker opens and closes from outside', async () => {
  const onOpen = jest.fn();
  const view = await show(<Bar pickerOpen={false} onPickerOpen={onOpen} />);
  await fireEvent.press(screen.getByLabelText('Add reaction'));
  expect(onOpen).toHaveBeenLastCalledWith(true);
  // Controlled: nothing opens until the owner says so.
  expect(screen.queryByLabelText('React with 😂')).toBeNull();
  await view.rerender(<AllProviders><Bar pickerOpen onPickerOpen={onOpen} /></AllProviders>);
  expect(screen.getByLabelText('React with 😂')).toBeTruthy();
  await view.rerender(<AllProviders><Bar pickerOpen={false} onPickerOpen={onOpen} /></AllProviders>);
  expect(screen.queryByLabelText('React with 😂')).toBeNull();
});

test('the bar closes the picker when the item changes', async () => {
  const bar = (mediaId: string) => (
    <AllProviders>
      <ReactionsBar mediaId={mediaId} reactions={[]} currentUserId="me" onAdd={jest.fn()} onRemove={jest.fn()} />
    </AllProviders>
  );
  const view = await render(bar('m1'));
  await fireEvent.press(screen.getByLabelText('Add reaction'));
  await view.rerender(bar('m2'));
  expect(screen.queryByLabelText('React with 😂')).toBeNull();
});
