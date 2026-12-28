import { act, renderHook } from '@testing-library/react-native';
import { useSheetRetry } from '../useSheetRetry';

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });
const tick = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

it('asks again until iOS shows the sheet, then stops', async () => {
  const onBlocked = jest.fn();
  // A photo is open: nothing calls onShown.
  const { result } = await renderHook(() => useSheetRetry(true, onBlocked));
  await tick(1000);
  expect(result.current.key).toBe(1);
  expect(onBlocked).not.toHaveBeenCalled();
  await tick(3000);
  expect(result.current.key).toBe(4);
  expect(onBlocked).toHaveBeenCalledTimes(1);
  // The photo closed and this attempt got through.
  await act(async () => { result.current.handlers.onShown(); });
  await tick(5000);
  expect(result.current.key).toBe(4);
});

it('leaves a sheet alone that is reopened while sliding away', async () => {
  const { result, rerender } = await renderHook((w: boolean) => useSheetRetry(w), { initialProps: true });
  await act(async () => { result.current.handlers.onShown(); });
  await rerender(false);
  await rerender(true);
  await tick(3000);
  expect(result.current.key).toBe(0);
  // Once it has really gone, the next opening is checked again.
  await rerender(false);
  await act(async () => { result.current.handlers.onClosed(); });
  await rerender(true);
  await tick(1000);
  expect(result.current.key).toBe(1);
});

it('does nothing while no sheet is wanted', async () => {
  const { result } = await renderHook(() => useSheetRetry(false));
  await tick(5000);
  expect(result.current.key).toBe(0);
});
