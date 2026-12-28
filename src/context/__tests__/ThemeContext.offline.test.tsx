import React from 'react';
import { Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, waitFor } from '@testing-library/react-native';
import { sessionStore } from '../../lib/sessionStore';
import { ThemeProvider, useTheme } from '../ThemeContext';

let mockAnswer: any;
const mockRead = jest.fn(() => Promise.resolve(mockAnswer));
jest.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ single: () => mockRead() }) }) }),
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
  },
}));

function Shown() {
  return <Text testID="gradient">{JSON.stringify(useTheme().accentGradient)}</Text>;
}
const shown = () => screen.getByTestId('gradient').props.children;

beforeEach(async () => {
  mockRead.mockClear();
  sessionStore.set({ user: { id: 'u1' } } as any);
  await AsyncStorage.setItem('cap_theme_v1:u1', JSON.stringify({
    accentColor: '#112233', homeLayout: 'list', accentGradient: '#112233,#445566',
  }));
});

const settle = () => new Promise(resolve => setTimeout(resolve, 50));

test('opening offline keeps a Pro user’s saved gradient', async () => {
  mockAnswer = { data: null, error: { message: 'TypeError: Network request failed', code: '' } };
  await render(<ThemeProvider><Shown /></ThemeProvider>);
  await waitFor(() => expect(mockRead).toHaveBeenCalled());
  await waitFor(async () => { await settle(); expect(shown()).toBe('["#112233","#445566"]'); });
});

test('a gradient removed on another device still goes away', async () => {
  mockAnswer = { data: { accent_color: '#112233', home_layout: 'list', accent_gradient: null }, error: null };
  await render(<ThemeProvider><Shown /></ThemeProvider>);
  await waitFor(() => expect(mockRead).toHaveBeenCalled());
  await waitFor(() => expect(shown()).toBe('null'));
});
