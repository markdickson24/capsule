import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import * as MediaLibrary from 'expo-media-library';
import { AllProviders } from '../../../../test/renderWithProviders';
import { toast } from '../../../lib/toast';
import { uploadQueue, UploadTask } from '../../../lib/uploadQueue';
import UploadTiles from '../UploadTiles';

// A photo that hasn't uploaded may exist nowhere else, so nothing removes it
// without asking.

jest.mock('../../../lib/uploadQueue', () => ({ uploadQueue: { retry: jest.fn(), dismiss: jest.fn() } }));
jest.mock('../../../lib/sentry', () => ({ reportError: jest.fn() }));
jest.mock('expo-media-library', () => ({ requestPermissionsAsync: jest.fn(), saveToLibraryAsync: jest.fn() }));

const task = (over: Partial<UploadTask> = {}): UploadTask => ({
  id: 't1', userId: 'u', capsuleId: 'c', uri: 'file:///a.jpg', mediaType: 'photo',
  mimeType: 'image/jpeg', status: 'failed', ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  toast.clear();
  (MediaLibrary.requestPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
});

const show = (...tasks: UploadTask[]) => render(<UploadTiles tasks={tasks} />, { wrapper: AllProviders });
const openSheet = () => fireEvent.press(screen.getByLabelText('Dismiss failed upload'));

test('the X asks first, and Keep keeps', async () => {
  await show(task());
  await openSheet();
  expect(screen.getByText('Remove this photo?')).toBeTruthy();
  expect(screen.getByText('It’s only on this phone. Save it to Photos to keep it.')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Keep'));
  await waitFor(() => expect(screen.queryByText('Remove this photo?')).toBeNull());
  expect(uploadQueue.dismiss).not.toHaveBeenCalled();
});

test('Remove dismisses the upload', async () => {
  await show(task({ mediaType: 'video' }));
  await openSheet();
  expect(screen.getByText('Remove this video?')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Remove'));
  await waitFor(() => expect(uploadQueue.dismiss).toHaveBeenCalledWith('t1'));
});

test('Retry stays one tap', async () => {
  await show(task());
  await fireEvent.press(screen.getByLabelText('Try upload again'));
  expect(uploadQueue.retry).toHaveBeenCalledWith('t1');
});

test.each([
  ['full', 'Capsule full', 'This capsule is full'],
  ['closed', 'Closed', 'This capsule is closed to new photos'],
  ['gone', 'Capsule gone', 'This capsule is no longer here'],
] as const)('a %s refusal says why and offers no Retry on the tile', async (refusal, label, title) => {
  await show(task({ refusal }));
  expect(screen.queryByLabelText('Try upload again')).toBeNull();
  await fireEvent.press(screen.getByLabelText(label));
  expect(screen.getByText(title)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Try again'));
  await waitFor(() => expect(uploadQueue.retry).toHaveBeenCalledWith('t1'));
});

test('a plain failure has no Try again in the sheet', async () => {
  await show(task());
  await openSheet();
  expect(screen.queryByLabelText('Try again')).toBeNull();
});

test('saving keeps the tile, both Dual shots included', async () => {
  await show(task({ altUri: 'file:///b.jpg' }));
  await openSheet();
  await fireEvent.press(screen.getByLabelText('Save to Photos'));
  await waitFor(() => expect(toast.get()?.message).toBe('Saved to Photos'));
  expect((MediaLibrary.saveToLibraryAsync as jest.Mock).mock.calls).toEqual([['file:///a.jpg'], ['file:///b.jpg']]);
  expect(uploadQueue.dismiss).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Dismiss failed upload')).toBeTruthy();
});

test('refused Photos access links to Settings; a failed save says so', async () => {
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  (MediaLibrary.requestPermissionsAsync as jest.Mock).mockResolvedValueOnce({ status: 'denied' });
  await show(task());
  await openSheet();
  await fireEvent.press(screen.getByLabelText('Save to Photos'));
  await waitFor(() => expect(toast.get()?.kind).toBe('error'));
  toast.get()!.action!.onPress();
  expect(openSettings).toHaveBeenCalled();
  expect(MediaLibrary.saveToLibraryAsync).not.toHaveBeenCalled();

  (MediaLibrary.saveToLibraryAsync as jest.Mock).mockRejectedValueOnce(new Error('full disk'));
  await openSheet(); // each choice closes the sheet, which would cover the toast
  await fireEvent.press(screen.getByLabelText('Save to Photos'));
  await waitFor(() => expect(toast.get()?.message).toBe('Couldn’t save to Photos. Try again.'));
});

test('a task that finishes while the sheet is open closes it, and it stays closed', async () => {
  const view = await show(task());
  await openSheet();
  await view.rerender(<UploadTiles tasks={[]} />);
  await waitFor(() => expect(screen.queryByText('Remove this photo?')).toBeNull());

  await view.rerender(<UploadTiles tasks={[task()]} />);
  await act(async () => {});
  expect(screen.queryByText('Remove this photo?')).toBeNull();
  expect(uploadQueue.dismiss).not.toHaveBeenCalled();
});

test('an upload waiting for the start date says so', async () => {
  await show(task({ status: 'uploading', notBefore: Date.now() + 86_400_000 }));
  expect(screen.getByText('Waiting to start')).toBeTruthy();
});
