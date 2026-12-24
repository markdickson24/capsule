import React from 'react';
import { TextInput } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import SignUpScreen from '../SignUpScreen';

const mockSignUp = jest.fn();
const mockVerify = jest.fn();
jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      signUp: (args: unknown) => mockSignUp(args),
      verifyOtp: (args: unknown) => mockVerify(args),
      resend: jest.fn(),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  },
}));

const navigation = { goBack: jest.fn(), replace: jest.fn() };
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const CODE = '6-digit verification code';

async function submit(password = 'long enough') {
  await render(<SignUpScreen navigation={navigation as any} />, { wrapper: AllProviders });
  await type('Email', 'sam@example.com');
  await type('Password', password);
  await fireEvent.press(screen.getByLabelText('Create account'));
}

beforeEach(() => {
  mockSignUp.mockReset().mockResolvedValue({ data: { session: null, user: { identities: [{}] } }, error: null });
  mockVerify.mockReset().mockResolvedValue({ error: null });
});

test('a short password never reaches signUp', async () => {
  await submit('short');
  expect(screen.getByText('Password must be at least 8 characters.')).toBeTruthy();
  expect(mockSignUp).not.toHaveBeenCalled();
});

test('an email that already has an account offers Sign in instead, keeping the email', async () => {
  mockSignUp.mockResolvedValue({ data: { session: null, user: { identities: [] } }, error: null });
  await submit();
  expect(await screen.findByText('That email already has an account.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Sign in instead'));
  expect(navigation.replace).toHaveBeenCalledWith('Login', { email: 'sam@example.com' });
});

test('six digits verify once, by themselves', async () => {
  mockVerify.mockReturnValue(new Promise(() => {}));
  await submit();
  await type(CODE, '123456');
  // The keyboard's Done, while the first call is still out.
  await fireEvent(screen.getByLabelText(CODE), 'submitEditing');
  expect(mockVerify).toHaveBeenCalledTimes(1);
  expect(mockVerify).toHaveBeenCalledWith({ email: 'sam@example.com', token: '123456', type: 'signup' });
});

test('a bad code is cleared, and Use a different email goes back to the form', async () => {
  mockVerify.mockResolvedValue({ error: { message: 'Token has expired or is invalid' } });
  await submit();
  await type(CODE, '000000');
  expect(await screen.findByText(/That code is invalid or expired/)).toBeTruthy();
  expect(screen.getByLabelText(CODE).props.value).toBe('');

  await fireEvent.press(screen.getByText('Use a different email'));
  expect(screen.getByLabelText('Email').props.value).toBe('sam@example.com');
});

// Verifying disables the field, which drops the keyboard.
test('after a wrong code the field takes focus again', async () => {
  // React Native's jest mock gives every TextInput this one spy.
  const focus = (TextInput as any).prototype.focus as jest.Mock;
  mockVerify.mockResolvedValue({ error: { message: 'Token has expired or is invalid' } });
  await submit();
  focus.mockClear();
  await type(CODE, '000000');
  await screen.findByText(/That code is invalid or expired/);
  expect(focus).toHaveBeenCalled();
});
