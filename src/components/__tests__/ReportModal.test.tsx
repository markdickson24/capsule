import React from 'react';
import { Keyboard, StyleSheet } from 'react-native';
import { act, render, fireEvent, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../test/renderWithProviders';
import { sessionStore } from '../../lib/sessionStore';
import ReportModal from '../ReportModal';

const mockInsert = jest.fn((_row: unknown) => Promise.resolve({ error: null }));
jest.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({ insert: (row: unknown) => mockInsert(row) }),
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
  },
}));

const listeners: Record<string, (e?: any) => void> = {};

async function open(onClose = jest.fn()) {
  const view = await render(
    <AllProviders>
      <ReportModal visible targetType="user" targetId="u2" onClose={onClose} />
    </AllProviders>,
  );
  return { onClose, view };
}

async function submit() {
  await fireEvent.press(screen.getByText('Spam or scam'));
  await fireEvent.press(screen.getByText('Submit report'));
}

describe('ReportModal', () => {
  beforeEach(() => {
    sessionStore.set({ user: { id: 'u1' } } as any);
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, cb: any) => {
      listeners[name] = cb;
      return { remove: jest.fn() };
    }) as any);
  });
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  it('submits and then closes by itself', async () => {
    jest.useFakeTimers();
    const { onClose } = await open();
    await submit();
    expect(screen.getByText('Report submitted')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(1500); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not fire the close timer after unmounting', async () => {
    jest.useFakeTimers();
    const { onClose, view } = await open();
    await submit();
    await view.unmount();
    await act(async () => { jest.advanceTimersByTime(1500); });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('backdrop tap dismisses the keyboard and keeps the form', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const { onClose } = await open();
    await act(async () => { listeners.keyboardWillShow({ endCoordinates: { height: 260 } }); });
    await fireEvent.changeText(screen.getByPlaceholderText('Add details (optional)'), 'typed');
    // The scrim and the X are both "Close"; the scrim comes first.
    await fireEvent.press(screen.getAllByLabelText('Close', { includeHiddenElements: true })[0]);
    expect(dismiss).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('typed')).toBeTruthy();
  });

  it('closes from the X even with the keyboard up', async () => {
    const { onClose } = await open();
    await act(async () => { listeners.keyboardWillShow({ endCoordinates: { height: 260 } }); });
    await fireEvent.press(screen.getAllByLabelText('Close', { includeHiddenElements: true })[1]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the card above the keyboard', async () => {
    await open();
    await act(async () => { listeners.keyboardWillShow({ endCoordinates: { height: 260 } }); });
    const spacer = screen.getByTestId('report-keyboard', { includeHiddenElements: true });
    expect(StyleSheet.flatten(spacer.props.style).height).toBe(244);
  });
});
