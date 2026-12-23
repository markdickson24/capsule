import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import ResetPasswordScreen from '../ResetPasswordScreen';

const mockUpdateUser = jest.fn();
jest.mock('../../../lib/supabase', () => ({
  supabase: {
    auth: {
      updateUser: (args: unknown) => mockUpdateUser(args),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  },
}));

const navigation = { replace: jest.fn() };

async function submit(password: string, confirm: string) {
  await render(<ResetPasswordScreen navigation={navigation as any} route={{} as any} />, { wrapper: AllProviders });
  await fireEvent.changeText(screen.getByLabelText('New password'), password);
  await fireEvent.changeText(screen.getByLabelText('Confirm password'), confirm);
  await fireEvent.press(screen.getByLabelText('Update password'));
}

beforeEach(() => mockUpdateUser.mockReset().mockResolvedValue({ error: null }));

test('passwords that differ never reach updateUser', async () => {
  await submit('long enough', 'long enouhg');
  expect(screen.getByText('Passwords do not match.')).toBeTruthy();
  expect(mockUpdateUser).not.toHaveBeenCalled();
});

test('after updating, Continue replaces the screen with the tabs', async () => {
  await submit('long enough', 'long enough');
  expect(mockUpdateUser).toHaveBeenCalledWith({ password: 'long enough' });
  expect(await screen.findByText('Password updated')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Continue'));
  expect(navigation.replace).toHaveBeenCalledWith('Tabs', undefined);
});
