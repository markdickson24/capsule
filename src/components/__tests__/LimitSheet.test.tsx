import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../test/renderWithProviders';
import { LimitSheet } from '../LimitSheet';

const upgrade = jest.fn();
const config = { title: 'Capsule Pro', message: 'Upgrade', actions: [{ label: 'Upgrade to Capsule Pro', style: 'primary' as const, onPress: upgrade }] };

beforeEach(() => { upgrade.mockClear(); jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

const sheet = (onDismiss: () => void) => <AllProviders><LimitSheet config={config} onDismiss={onDismiss} /></AllProviders>;

// The upgrade button on a repeating group did nothing: a fixed 280ms delay ran
// out while the sheet was still up, and iOS refuses to present over it.
test('the action waits until iOS says the sheet is gone, then runs once', async () => {
  const onDismiss = jest.fn();
  await render(sheet(onDismiss));
  await fireEvent.press(screen.getByText('Upgrade to Capsule Pro'));
  expect(onDismiss).toHaveBeenCalledTimes(1);

  await act(async () => { jest.advanceTimersByTime(500); });
  expect(upgrade).not.toHaveBeenCalled();

  await fireEvent(screen.getByText('Upgrade to Capsule Pro'), 'dismiss');
  expect(upgrade).toHaveBeenCalledTimes(1);

  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(upgrade).toHaveBeenCalledTimes(1);
});

test('the action still runs if the dismissal is never reported', async () => {
  await render(sheet(jest.fn()));
  await fireEvent.press(screen.getByText('Upgrade to Capsule Pro'));
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(upgrade).toHaveBeenCalledTimes(1);
});
