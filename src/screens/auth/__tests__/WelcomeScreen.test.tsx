import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import WelcomeScreen from '../WelcomeScreen';

jest.mock('../../../lib/supabase', () => ({
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } },
}));
jest.mock('../../../lib/googleAuth', () => ({ signInWithGoogle: jest.fn() }));
jest.mock('../../../lib/appleAuth', () => ({ signInWithApple: jest.fn() }));

const navigation = { navigate: jest.fn() };
const open = () => render(<WelcomeScreen navigation={navigation as any} />, { wrapper: AllProviders });
const EXPIRED = 'Your session expired. Please sign in again.';

afterEach(() => jest.restoreAllMocks());

test('the expired-session banner takes the wordmark’s place until dismissed', async () => {
  jest.spyOn(sessionStore, 'consumeSessionExpired').mockResolvedValue(true);
  await open();
  expect(await screen.findByText(EXPIRED)).toBeTruthy();
  expect(screen.queryByLabelText('Capsule')).toBeNull();

  await fireEvent.press(screen.getByLabelText('Dismiss'));
  expect(screen.queryByText(EXPIRED)).toBeNull();
  expect(screen.getByLabelText('Capsule')).toBeTruthy();
});

test('Create account and Sign in go to their screens', async () => {
  jest.spyOn(sessionStore, 'consumeSessionExpired').mockResolvedValue(false);
  await open();
  await fireEvent.press(screen.getByLabelText('Create account'));
  expect(navigation.navigate).toHaveBeenLastCalledWith('SignUp');
  await fireEvent.press(screen.getByLabelText('Sign in'));
  expect(navigation.navigate).toHaveBeenLastCalledWith('Login');
});
