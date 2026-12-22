import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../test/renderWithProviders';
import ToastHost from '../ToastHost';
import { toast } from '../../lib/toast';

// ThemeProvider subscribes to auth changes on mount.
jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
  },
}));
// The real icon renders a font glyph; expose the icon name so it can be asserted.
jest.mock('@expo/vector-icons', () => {
  const { Text } = require('react-native');
  return { Ionicons: ({ name }: { name: string }) => <Text>{`icon:${name}`}</Text> };
});

// Error toasts used to show the success checkmark ("✓ Couldn't decline — try again.").
describe('ToastHost icon', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(async () => {
    await act(async () => { toast.clear(); });
    jest.useRealTimers();
  });

  it('shows an alert icon, not the checkmark, for an error', async () => {
    await render(<ToastHost />, { wrapper: AllProviders });
    await act(async () => { toast.error("Couldn't decline — try again."); });

    expect(screen.getByText("Couldn't decline — try again.")).toBeTruthy();
    expect(screen.getByText('icon:alert-circle')).toBeTruthy();
    expect(screen.queryByText('icon:checkmark-circle')).toBeNull();
  });

  it('keeps the checkmark for a success', async () => {
    await render(<ToastHost />, { wrapper: AllProviders });
    await act(async () => { toast.show('Archived'); });

    expect(screen.getByText('icon:checkmark-circle')).toBeTruthy();
    expect(screen.queryByText('icon:alert-circle')).toBeNull();
  });
});
