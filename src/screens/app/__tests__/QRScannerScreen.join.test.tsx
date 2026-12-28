import React from 'react';
import { Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import QRScannerScreen from '../QRScannerScreen';
import { joinGroupConfirm } from '../../../components/JoinGroupConfirm';
import { toast } from '../../../lib/toast';
import { LOOKUP_ERRORS } from '../../../lib/joinPreview';

const mockReplace = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ replace: mockReplace, goBack: jest.fn() }),
}));

let mockPermission: { granted: boolean; canAskAgain: boolean };
jest.mock('expo-camera', () => {
  const { View } = require('react-native');
  return {
    CameraView: (props: any) => <View testID="camera" {...props} />,
    useCameraPermissions: () => [mockPermission, jest.fn(), jest.fn()],
  };
});

let mockRow: Record<string, unknown>;
let mockLookupError: { message?: string; code?: string } | null;
let mockWriteError: { message: string } | null;
const mockWrites: { op: string; values: any }[] = [];
jest.mock('../../../lib/supabase', () => {
  const chain: any = {
    insert: (values: any) => { mockWrites.push({ op: 'insert', values }); return chain; },
    update: (values: any) => { mockWrites.push({ op: 'update', values }); return chain; },
    eq: () => chain,
    then: (resolve: (v: any) => void) => resolve({ error: mockWriteError }),
  };
  return {
    supabase: {
      rpc: () => Promise.resolve(mockLookupError ? { data: null, error: mockLookupError } : { data: [mockRow], error: null }),
      from: () => chain,
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
    },
  };
});

const row = { id: 'cap-1', title: 'Beach trip', owner_name: 'Maya Chen', owner_avatar: null, member_count: 7, already_member: false, is_pending: false };

async function scan() {
  await render(<QRScannerScreen />, { wrapper: AllProviders });
  await act(async () => {
    fireEvent(screen.getByTestId('camera'), 'barcodeScanned', { data: 'capsule://join/cap-1' });
  });
}
const accept = () => screen.getByRole('button', { name: 'Join capsule' });

beforeEach(() => {
  mockPermission = { granted: true, canAskAgain: true };
  mockRow = row;
  mockLookupError = null;
  mockWriteError = null;
  mockWrites.length = 0;
  mockReplace.mockClear();
  sessionStore.set({ user: { id: 'me' } } as any);
});

describe('QR scanner join', () => {
  it('hands a group poster to the sheet, stays locked while it is open, then scans again', async () => {
    const request = jest.spyOn(joinGroupConfirm, 'request');
    mockRow = { group_id: 'g-1', name: 'Owen Hall', member_count: 3, recurrence_interval: 'weekly' };
    await render(<QRScannerScreen />, { wrapper: AllProviders });
    jest.useFakeTimers();
    const camera = () => screen.getByTestId('camera');
    await act(async () => { fireEvent(camera(), 'barcodeScanned', { data: 'https://getcapsuleapp.com/g/Owen' }); });
    expect(request).toHaveBeenCalledWith('owen', expect.any(Function));
    expect(camera().props.onBarcodeScanned).toBeUndefined();
    await act(async () => { joinGroupConfirm.hide(); });
    await act(async () => { jest.advanceTimersByTime(2000); });
    expect(camera().props.onBarcodeScanned).toEqual(expect.any(Function));
    // Joining from here replaces the scanner, as with a capsule.
    request.mock.calls[0][1]!('g-1');
    expect(mockReplace).toHaveBeenCalledWith('GroupDetail', { groupId: 'g-1' });
    jest.useRealTimers();
  });

  it.each([
    [{ message: 'TypeError: Network request failed' }, 'Couldn’t load this invite', 'Check your connection and scan again.'],
    [{ code: '22P02' }, 'This invite doesn’t work', 'The capsule doesn’t exist or the invite has expired.'],
  ])('answers a failed lookup %j', async (error, title, sub) => {
    mockLookupError = error;
    await scan();
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText(sub)).toBeTruthy();
  });

  it('stays locked while the group sheet retries', async () => {
    await render(<QRScannerScreen />, { wrapper: AllProviders });
    jest.useFakeTimers();
    mockLookupError = { message: 'TypeError: Network request failed' };
    const camera = () => screen.getByTestId('camera');
    await act(async () => { fireEvent(camera(), 'barcodeScanned', { data: 'https://getcapsuleapp.com/g/Owen' }); });
    mockLookupError = null;
    mockRow = { group_id: 'g-1', name: 'Owen Hall', member_count: 3, recurrence_interval: 'weekly' };
    await act(async () => { joinGroupConfirm.retry(); });
    await act(async () => { jest.advanceTimersByTime(2000); });
    expect(joinGroupConfirm.get().preview?.name).toBe('Owen Hall');
    expect(camera().props.onBarcodeScanned).toBeUndefined();
    await act(async () => { joinGroupConfirm.hide(); });
    jest.useRealTimers();
  });

  it('shows the card and joins with an INSERT', async () => {
    await scan();
    expect(screen.getByText('Beach trip')).toBeTruthy();
    expect(screen.getByText('by Maya Chen · 7 people')).toBeTruthy();
    expect(mockWrites).toHaveLength(0);
    await act(async () => { fireEvent.press(accept()); });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('CapsuleDetail', { capsuleId: 'cap-1' }));
    expect(mockWrites.map(w => w.op)).toEqual(['insert']);
    expect(mockWrites[0].values).toMatchObject({ capsule_id: 'cap-1', user_id: 'me', role: 'contributor' });
  });

  it('accepts a pending invite with an UPDATE', async () => {
    mockRow = { ...row, is_pending: true };
    await scan();
    await act(async () => { fireEvent.press(accept()); });
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockWrites.map(w => w.op)).toEqual(['update']);
  });

  it('disables the button when the capsule is full', async () => {
    mockWriteError = { message: 'MEMBER_LIMIT_REACHED' };
    await scan();
    await act(async () => { fireEvent.press(accept()); });
    expect(screen.getByText('This capsule is full. Ask the owner to upgrade for more people.')).toBeTruthy();
    expect(accept().props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => { fireEvent.press(accept()); });
    expect(mockWrites).toHaveLength(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('keeps a scan error up until a good code is scanned', async () => {
    await render(<QRScannerScreen />, { wrapper: AllProviders });
    jest.useFakeTimers();
    const read = (data: string) => act(async () => { fireEvent(screen.getByTestId('camera'), 'barcodeScanned', { data }); });
    await read('nonsense');
    await act(async () => { jest.advanceTimersByTime(2500); });
    expect(screen.getByText(LOOKUP_ERRORS.badCode.title)).toBeTruthy();
    await read('capsule://join/cap-1');
    expect(screen.getByText('Beach trip')).toBeTruthy();
    expect(screen.queryByText(LOOKUP_ERRORS.badCode.title)).toBeNull();
    jest.useRealTimers();
  });

  it('says a failed join once, with no toast', async () => {
    const error = jest.spyOn(toast, 'error');
    mockWriteError = { message: 'boom' };
    await scan();
    await act(async () => { fireEvent.press(accept()); });
    expect(screen.getAllByText("Couldn't join. Try again.")).toHaveLength(1);
    expect(error).not.toHaveBeenCalled();
  });

  it('offers Settings once camera access was refused', async () => {
    mockPermission = { granted: false, canAskAgain: false };
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await render(<QRScannerScreen />, { wrapper: AllProviders });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Open Settings' })); });
    expect(open).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Close scanner' })).toBeTruthy();
  });
});
