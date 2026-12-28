import React from 'react';
import { TextInput } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { AUTH_NETWORK_MESSAGE } from '../../../lib/authErrors';
import SignUpScreen from '../SignUpScreen';

const mockSignUp = jest.fn();
const mockVerify = jest.fn();
const mockResend = jest.fn();
jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      signUp: (args: unknown) => mockSignUp(args),
      verifyOtp: (args: unknown) => mockVerify(args),
      resend: (args: unknown) => mockResend(args),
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
  mockResend.mockReset().mockResolvedValue({ error: null });
  navigation.replace.mockClear();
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

const offline = { name: 'AuthRetryableFetchError', status: 0, message: 'Network request failed' };

test('a code that never reached the server keeps its digits for another try', async () => {
  mockVerify.mockResolvedValueOnce({ error: offline });
  await submit();
  await type(CODE, '123456');
  expect(await screen.findByText(AUTH_NETWORK_MESSAGE)).toBeTruthy();
  expect(screen.getByLabelText(CODE).props.value).toBe('123456');

  await fireEvent.press(screen.getByLabelText('Continue'));
  expect(mockVerify).toHaveBeenCalledTimes(2);
});

// AUTHNAV-8: arriving from Login with an account that was never confirmed.
const confirm = () =>
  render(<SignUpScreen navigation={navigation as any} route={{ params: { confirmEmail: 'sam@example.com' } } as any} />, { wrapper: AllProviders });

test('from Login: the code step, with one new code sent and a cooldown', async () => {
  await confirm();
  await act(async () => {});
  expect(screen.getByLabelText(CODE)).toBeTruthy();
  expect(screen.getByText('We sent a 6-digit code to')).toBeTruthy();
  expect(screen.getByText('Resend code (60s)')).toBeTruthy();
  await type(CODE, '12');
  expect(mockResend.mock.calls).toEqual([[{ type: 'signup', email: 'sam@example.com' }]]);
  expect(mockSignUp).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByText('Use a different email'));
  expect(navigation.replace).toHaveBeenCalledWith('Login');
});

test('from Login: nothing is claimed as sent while the send is out', async () => {
  mockResend.mockReturnValue(new Promise(() => {}));
  await confirm();
  expect(screen.getByText('Enter the 6-digit code for')).toBeTruthy();
  expect(screen.queryByText('We sent a 6-digit code to')).toBeNull();
});

test.each([
  [offline, AUTH_NETWORK_MESSAGE],
  [{ status: 429, message: 'rate limit' }, "Couldn't send a new code. Try again in a moment."],
])('from Login: a failed send still takes a code, and can be retried', async (error, message) => {
  mockResend.mockResolvedValueOnce({ error });
  await confirm();
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.queryByText('We sent a 6-digit code to')).toBeNull();
  expect(screen.getByLabelText(CODE)).toBeTruthy();

  await fireEvent.press(screen.getByText('Resend code'));
  expect(await screen.findByText('We sent a 6-digit code to')).toBeTruthy();
  expect(mockResend).toHaveBeenCalledTimes(2);
});
