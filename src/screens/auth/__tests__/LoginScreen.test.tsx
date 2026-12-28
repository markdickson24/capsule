import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import LoginScreen from '../LoginScreen';

const mockSignIn = jest.fn();
const mockReset = jest.fn();
jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithPassword: (args: unknown) => mockSignIn(args),
      resetPasswordForEmail: (...args: unknown[]) => mockReset(...args),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  },
}));
jest.mock('../../../lib/googleAuth', () => ({ signInWithGoogle: jest.fn() }));
jest.mock('../../../lib/appleAuth', () => ({ signInWithApple: jest.fn() }));

const navigation = { goBack: jest.fn(), replace: jest.fn() };
const open = () => render(<LoginScreen navigation={navigation as any} route={{ params: undefined } as any} />, { wrapper: AllProviders });
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);

// The box around the input draws the border.
const passwordBorder = () => StyleSheet.flatten(screen.getByLabelText('Password').parent!.props.style).borderColor;

beforeEach(() => {
  mockSignIn.mockReset();
  mockReset.mockReset().mockResolvedValue({ error: null });
});

test('a wrong password shows plain words, which go away on edit', async () => {
  mockSignIn.mockResolvedValue({ error: { message: 'Invalid login credentials' } });
  await open();
  await type('Email', ' sam@example.com ');
  await type('Password', ' wrong one ');
  await fireEvent.press(screen.getByLabelText('Sign in'));

  expect(mockSignIn).toHaveBeenCalledWith({ email: 'sam@example.com', password: ' wrong one ' });
  expect(await screen.findByText('Incorrect email or password.')).toBeTruthy();
  expect(passwordBorder()).toBe('#FF3B30');

  await type('Password', 'another');
  expect(screen.queryByText('Incorrect email or password.')).toBeNull();
});

test('a dead network says so without marking the password', async () => {
  mockSignIn.mockResolvedValue({ error: { message: 'Network request failed' } });
  await open();
  await type('Email', 'sam@example.com');
  await type('Password', 'right one');
  await fireEvent.press(screen.getByLabelText('Sign in'));

  expect(await screen.findByText(/Couldn't reach Capsule/)).toBeTruthy();
  expect(passwordBorder()).toBe('transparent');
});

// AUTHNAV-8: the email holds a 6-digit code, so go where it can be typed.
test.each([
  [{ code: 'email_not_confirmed', message: 'Email not confirmed' }],
  [{ message: 'Email not confirmed' }],
])('an unconfirmed account goes to the code step', async error => {
  mockSignIn.mockResolvedValue({ error });
  await open();
  await type('Email', ' sam@example.com ');
  await type('Password', 'right one');
  await fireEvent.press(screen.getByLabelText('Sign in'));

  expect(navigation.replace).toHaveBeenCalledWith('SignUp', { confirmEmail: 'sam@example.com' });
  expect(screen.queryByText(/confirm your email/)).toBeNull();
});

test('forgot password sends the reset link back into the app', async () => {
  await open();
  await type('Email', 'sam@example.com');
  await fireEvent.press(screen.getByText('Forgot password?'));
  expect(screen.getByLabelText('Your email address').props.value).toBe('sam@example.com');

  await fireEvent.press(screen.getByLabelText('Send reset link'));
  expect(mockReset).toHaveBeenCalledWith('sam@example.com', { redirectTo: 'capsule://reset-password' });
  expect(await screen.findByText('Check your email for a reset link.')).toBeTruthy();

  await fireEvent.press(screen.getByLabelText('Back to sign in'));
  expect(screen.getByLabelText('Password')).toBeTruthy();
});

test('Return on the forgot-password field sends the link, and the field autofills', async () => {
  await open();
  await fireEvent.press(screen.getByText('Forgot password?'));
  expect(screen.getByLabelText('Your email address').props.autoComplete).toBe('email');

  await type('Your email address', 'sam@example.com');
  await fireEvent(screen.getByLabelText('Your email address'), 'submitEditing');
  expect(mockReset).toHaveBeenCalledWith('sam@example.com', { redirectTo: 'capsule://reset-password' });
});
