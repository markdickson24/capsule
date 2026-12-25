import React from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import OpeningAnimation from '../brand/OpeningAnimation';
import { FAILSAFE_MS, OPENING_MS, openingState } from '../../lib/openingState';

const up = () => screen.queryByTestId('opening-animation', { includeHiddenElements: true }) !== null;
// In steps: effects (which start the fade) only flush when an act() ends.
async function wait(ms: number) {
  for (let left = ms; left > 0; left -= 100) {
    await act(async () => { await jest.advanceTimersByTimeAsync(Math.min(100, left)); });
  }
}

beforeEach(() => {
  jest.useFakeTimers();
  openingState.resetForTests();
  openingState.begin();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  // Under jest a native-driver animation reports back at once; make each take
  // as long as it says it does.
  jest.spyOn(Animated, 'timing').mockImplementation((_value, config) => {
    let id: ReturnType<typeof setTimeout>;
    return {
      start: (done?: Animated.EndCallback) => { id = setTimeout(() => done?.({ finished: true }), config.duration); },
      stop: () => clearTimeout(id),
      reset: () => clearTimeout(id),
    };
  });
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

test('plays to the end even when the app is ready at once', async () => {
  openingState.setReady(true);
  await render(<OpeningAnimation />);
  await wait(OPENING_MS - 300);
  expect(up()).toBe(true);
  await wait(1000);
  expect(up()).toBe(false);
  expect(openingState.isHolding()).toBe(false);
});

test('holds the finished wordmark until the app is ready', async () => {
  await render(<OpeningAnimation />);
  await wait(OPENING_MS + 2000);
  expect(up()).toBe(true);
  await act(async () => { openingState.setReady(true); });
  await wait(1000);
  expect(up()).toBe(false);
});

test('the failsafe takes it away when the app never gets ready', async () => {
  await render(<OpeningAnimation />);
  await wait(FAILSAFE_MS - 100);
  expect(up()).toBe(true);
  await wait(1000);
  expect(up()).toBe(false);
});

test('never plays a second time', async () => {
  openingState.finish();
  await render(<OpeningAnimation />);
  expect(up()).toBe(false);
});
