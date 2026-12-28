import { AppState } from 'react-native';
import { renderHook } from '@testing-library/react-native';
import { useRevenueCat } from '../../hooks/useRevenueCat';

const mockIdentify = jest.fn(async (_id: string) => false);
const mockReset = jest.fn(async () => {});
jest.mock('../purchases', () => ({
  configurePurchases: jest.fn(),
  identifyUser: (id: string) => mockIdentify(id),
  resetUser: () => mockReset(),
}));

test('identifies again on foreground, and resets on sign-out even if logIn never succeeded here', async () => {
  const remove = jest.fn();
  let onChange: (s: string) => void = () => {};
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_: any, cb: any) => {
    onChange = cb;
    return { remove } as any;
  });
  const { rerender } = await renderHook(({ id }: { id?: string }) => useRevenueCat(id), { initialProps: { id: 'u1' } });
  expect(mockIdentify.mock.calls).toEqual([['u1']]);
  onChange('background');
  onChange('active');
  expect(mockIdentify.mock.calls).toEqual([['u1'], ['u1']]);
  await rerender({ id: undefined });
  expect(remove).toHaveBeenCalled();
  expect(mockReset).toHaveBeenCalledTimes(1);
});
