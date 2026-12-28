import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import { sessionStore } from '../../../lib/sessionStore';
import { cache } from '../../../lib/cache';
import { toast } from '../../../lib/toast';
import { reportError } from '../../../lib/sentry';
import { Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CameraScreen from '../CameraScreen';

// Which capsule a shot goes to, the way out of the screen, zoom across a flip and
// the shutter once recording is locked, and what a refused permission or a failed
// capture says.

jest.mock('../../../hooks/useEntitlements', () => ({ useEntitlements: () => ({ isPro: false, loading: false }) }));
jest.mock('../../../../modules/expo-video-stitcher', () => ({ stitchVideos: jest.fn() }));
jest.mock('../../../lib/sentry', () => ({ reportError: jest.fn() }));
let mockDual = false;
const mockDualCamera = { capturePhoto: jest.fn(), recordAsync: jest.fn(), stopRecording: jest.fn() };
jest.mock('../../../../modules/expo-dual-camera', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    DualCameraView: React.forwardRef((props: any, ref: any) => {
      React.useImperativeHandle(ref, () => mockDualCamera);
      return <View testID="dual" {...props} />;
    }),
    get isDualCameraSupported() { return mockDual; },
  };
});

// Route params and focus that re-render the screen when they change.
const mockNav = {
  params: undefined as any,
  focused: true,
  listeners: new Set<() => void>(),
  emit() { this.listeners.forEach(l => l()); },
  navigate: jest.fn(),
  goBack: jest.fn(),
  canGoBack: jest.fn(() => true),
  setParams: jest.fn((p: object) => { mockNav.params = { ...mockNav.params, ...p }; mockNav.emit(); }),
};
jest.mock('@react-navigation/native', () => {
  const React = require('react');
  const useMockNav = () => {
    const [, render] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
      mockNav.listeners.add(render);
      return () => { mockNav.listeners.delete(render); };
    }, []);
  };
  return {
    ...jest.requireActual('@react-navigation/native'),
    useNavigation: () => mockNav,
    useRoute: () => { useMockNav(); return { params: mockNav.params }; },
    useIsFocused: () => { useMockNav(); return mockNav.focused; },
  };
});

let mockGranted = true;
// What the two permission hooks hold, and what asking again answers.
type MockPermission = { granted: boolean; canAskAgain?: boolean };
let mockCameraAnswer: MockPermission | null = null;
let mockMic: MockPermission = { granted: true };
let mockMicAnswer: MockPermission = { granted: true };
let mockEndRecording: (v: { uri: string }) => void = () => {};
const mockCamera = {
  takePictureAsync: jest.fn(() => Promise.resolve({ uri: 'file:///a.jpg' })),
  recordAsync: jest.fn(() => new Promise<{ uri: string }>(resolve => { mockEndRecording = resolve; })),
  stopRecording: jest.fn(() => mockEndRecording({ uri: 'file:///v.mov' })),
};
jest.mock('expo-camera', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    CameraView: React.forwardRef((props: any, ref: any) => {
      React.useImperativeHandle(ref, () => mockCamera);
      return <View testID="camera" {...props} />;
    }),
    // Like expo's hook: a request's answer becomes the status.
    useCameraPermissions: () => {
      const [answer, setAnswer] = React.useState(null);
      return [answer ?? { granted: mockGranted }, async () => { setAnswer(mockCameraAnswer); return mockCameraAnswer; }];
    },
    useMicrophonePermissions: () => [mockMic, async () => mockMicAnswer],
  };
});

const mockCapsule = (id: string, title: string, unlock_at: string) => ({
  capsule_id: id,
  capsules: {
    id, title, status: 'active', owner_id: 'user-1', cover_key: null,
    unlock_at, unlock_mode: 'time', owner: { subscription_tier: 'free' },
  },
});
let mockRows: ReturnType<typeof mockCapsule>[] = [];
let mockError: Error | null = null;

jest.mock('../../../lib/supabase', () => {
  const mockChain: any = {
    then: (resolve: (v: any) => void) => resolve({ data: mockError ? null : mockRows, error: mockError }),
  };
  for (const m of ['select', 'eq', 'not', 'in']) mockChain[m] = () => mockChain;
  return {
    supabase: {
      from: () => mockChain,
      rpc: () => Promise.resolve({ data: 3, error: null }),
      auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    },
  };
});

const lake = mockCapsule('lake', 'Lake Weekend', '2099-01-04T12:00:00.000Z');
const ski = mockCapsule('ski', 'Ski Trip', '2099-02-04T12:00:00.000Z');

beforeEach(async () => {
  cache.clear();
  await AsyncStorage.clear(); // the last good capsule list is saved there
  sessionStore.set({ user: { id: 'user-1' } } as any);
  mockRows = [lake, ski];
  mockError = null;
  mockGranted = true;
  mockCameraAnswer = null;
  mockMic = mockMicAnswer = { granted: true };
  mockDual = false;
  toast.clear();
  mockNav.params = undefined;
  mockNav.focused = true;
  jest.clearAllMocks();
  mockNav.canGoBack.mockReturnValue(true);
});

const open = (params?: object) => {
  mockNav.params = params;
  return render(<CameraScreen />, { wrapper: AllProviders });
};

// One finger, as PanResponder reads it: it has moved `dx` since the last event.
const touch = (dx = 0, time = 1) => ({
  nativeEvent: { touches: [] },
  touchHistory: {
    numberActiveTouches: 1,
    indexOfSingleActiveTouch: 0,
    mostRecentTimeStamp: time,
    touchBank: [{
      touchActive: true, currentTimeStamp: time, previousTimeStamp: 0,
      startPageX: 0, startPageY: 0, previousPageX: 0, previousPageY: 0, currentPageX: dx, currentPageY: 0,
    }],
  },
});

const shutter = () => screen.getByLabelText(/^Shutter/);
async function takePhoto() {
  await fireEvent(shutter(), 'responderGrant', touch());
  await fireEvent(shutter(), 'responderRelease', touch());
}
const sentTo = () => mockNav.navigate.mock.calls.find(c => c[0] === 'Preview')![1].targetCapsuleId;

test('the chosen capsule survives a shot', async () => {
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Choose capsules, Ski Trip'));
  await takePhoto();
  await waitFor(() => expect(mockNav.navigate).toHaveBeenCalled());
  expect(sentTo()).toBe('ski');

  await act(async () => { mockNav.focused = false; mockNav.emit(); });
  await act(async () => { mockNav.focused = true; mockNav.emit(); });
  expect(screen.getByLabelText('Choose capsules, Ski Trip')).toBeTruthy();
});

test('an unlocked capsule is not sent', async () => {
  await open({ targetCapsuleId: 'gone' });
  await waitFor(() => screen.getByLabelText('Choose capsules, Pick a capsule after'));
  expect(mockNav.params.targetCapsuleId).toBeUndefined();
  await takePhoto();
  await waitFor(() => expect(mockNav.navigate).toHaveBeenCalled());
  expect(sentTo()).toBeUndefined();

  mockNav.navigate.mockClear();
  await act(async () => { mockNav.focused = false; mockNav.emit(); });
  await act(async () => { mockNav.focused = true; mockNav.emit(); });
  await takePhoto();
  await waitFor(() => expect(mockNav.navigate).toHaveBeenCalled());
  expect(sentTo()).toBeUndefined();
});

test("a failed list doesn't block the shutter", async () => {
  mockError = new Error('offline');
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Choose capsules, Couldn’t load capsules'));
  await takePhoto();
  await waitFor(() => expect(mockNav.navigate).toHaveBeenCalled());
  expect(sentTo()).toBe('ski');
});

test('choosing in the sheet closes it', async () => {
  await open();
  await fireEvent.press(await screen.findByLabelText('Choose capsules, Pick a capsule after'));
  await fireEvent.press(screen.getByLabelText(/^Lake Weekend,/));

  await waitFor(() => screen.getByLabelText('Choose capsules, Lake Weekend'));
  await waitFor(() => expect(screen.queryByText('Add to')).toBeNull());
});

test('close clears the capsule and goes back', async () => {
  await open({ targetCapsuleId: 'ski' });
  await fireEvent.press(screen.getByLabelText('Close camera'));
  expect(mockNav.setParams).toHaveBeenCalledWith({ targetCapsuleId: undefined });
  expect(mockNav.goBack).toHaveBeenCalled();

  mockNav.canGoBack.mockReturnValue(false);
  await fireEvent.press(screen.getByLabelText('Close camera'));
  expect(mockNav.navigate).toHaveBeenCalledWith('Tabs', { screen: 'Home' });
});

test('permission denied still has a way out', async () => {
  mockGranted = false;
  await open();
  expect(screen.getByLabelText('Close camera')).toBeTruthy();
});

test('flipping resets zoom', async () => {
  await open();
  await fireEvent(screen.getByTestId('camera'), 'availableLensesChanged', { lenses: [], minZoomFactor: 0.5 });
  await fireEvent.press(screen.getByLabelText('Zoom 0.5×'));
  expect(screen.getByTestId('camera').props.zoomFactor).toBe(0.5);

  await fireEvent.press(screen.getByLabelText('Flip camera'));
  expect(screen.getByTestId('camera').props.zoomFactor).toBe(1);
  expect(screen.queryByLabelText('Zoom 0.5×')).toBeNull();
});

test('a tap while locked stops the recording and takes no photo', async () => {
  await open({ targetCapsuleId: 'ski' });
  await waitFor(() => screen.getByLabelText('Choose capsules, Ski Trip'));

  await fireEvent(shutter(), 'responderGrant', touch());
  await waitFor(() => expect(mockCamera.recordAsync).toHaveBeenCalled());
  await fireEvent(shutter(), 'responderMove', touch(100, 2));
  await fireEvent(shutter(), 'responderRelease', touch(100, 3));
  expect(mockCamera.stopRecording).not.toHaveBeenCalled();

  const stop = screen.getByLabelText('Stop recording');
  await fireEvent(stop, 'responderGrant', touch(0, 4));
  expect(mockCamera.stopRecording).not.toHaveBeenCalled();
  await fireEvent(stop, 'responderRelease', touch(0, 5));

  await waitFor(() => expect(mockNav.navigate).toHaveBeenCalledWith('Preview', expect.objectContaining({
    uri: 'file:///v.mov', mediaType: 'video', targetCapsuleId: 'ski',
  })));
  expect(mockCamera.stopRecording).toHaveBeenCalledTimes(1);
  expect(mockCamera.takePictureAsync).not.toHaveBeenCalled();
});

test('an opened capsule stays the destination across shots', async () => {
  mockRows = [lake];
  await open({ targetCapsuleId: 'old', openedTitle: 'Last Summer' });
  await waitFor(() => screen.getByText('Already open'));
  expect(screen.getByLabelText('Choose capsules, Last Summer')).toBeTruthy();
  await takePhoto();
  await waitFor(() => expect(mockNav.navigate).toHaveBeenCalled());
  expect(sentTo()).toBe('old');

  mockNav.navigate.mockClear();
  await act(async () => { mockNav.focused = false; mockNav.emit(); });
  await act(async () => { mockNav.focused = true; mockNav.emit(); });
  await takePhoto();
  await waitFor(() => expect(mockNav.navigate).toHaveBeenCalled());
  expect(sentTo()).toBe('old');
});

test('choosing another capsule replaces an opened one', async () => {
  mockRows = [lake];
  await open({ targetCapsuleId: 'old', openedTitle: 'Last Summer' });
  await fireEvent.press(await screen.findByLabelText('Choose capsules, Last Summer'));
  await fireEvent.press(screen.getByLabelText(/^Lake Weekend,/));

  await waitFor(() => screen.getByLabelText('Choose capsules, Lake Weekend'));
  expect(mockNav.params).toEqual({ targetCapsuleId: 'lake', openedTitle: undefined });
  await takePhoto();
  await waitFor(() => expect(mockNav.navigate).toHaveBeenCalled());
  expect(sentTo()).toBe('lake');
});

// Flipping while recording: each side is its own clip, and none may go missing.
const mockStitch = jest.requireMock('../../../../modules/expo-video-stitcher').stitchVideos as jest.Mock;
const facing = () => screen.getByTestId('camera').props.facing;
const cameraReady = () => fireEvent(screen.getByTestId('camera'), 'availableLensesChanged', { lenses: [] });
const flip = () => fireEvent.press(screen.getByLabelText('Flip camera'));
const endClip = (uri: string) => act(async () => { mockEndRecording({ uri }); });

async function recordLocked() {
  mockStitch.mockResolvedValue({ uri: 'file:///joined.mp4' });
  mockCamera.stopRecording.mockImplementation(() => {}); // clips end when the test says so
  await open();
  await fireEvent(shutter(), 'responderGrant', touch());
  await waitFor(() => expect(mockCamera.recordAsync).toHaveBeenCalledTimes(1));
  await fireEvent(shutter(), 'responderMove', touch(100, 2));
  await fireEvent(shutter(), 'responderRelease', touch(100, 3));
}
async function stop() {
  await fireEvent(screen.getByLabelText('Stop recording'), 'responderGrant', touch(0, 8));
  await fireEvent(screen.getByLabelText('Stop recording'), 'responderRelease', touch(0, 9));
}

test('a flip saves the clip before switching, and every clip is joined in order', async () => {
  await recordLocked();

  await flip();
  expect(mockCamera.stopRecording).toHaveBeenCalled();
  expect(facing()).toBe('back'); // still saving: switching now could spoil the clip
  await endClip('file:///1.mov');
  expect(facing()).toBe('front');
  expect(mockCamera.recordAsync).toHaveBeenCalledTimes(1); // new camera not ready yet
  await cameraReady();
  expect(mockCamera.recordAsync).toHaveBeenCalledTimes(2);

  await flip();
  await endClip('file:///2.mov');
  await cameraReady();
  expect(facing()).toBe('back');

  await stop();
  await endClip('file:///3.mov');
  expect(mockStitch).toHaveBeenCalledWith(['file:///1.mov', 'file:///2.mov', 'file:///3.mov']);
  expect(mockNav.navigate).toHaveBeenCalledWith('Preview', expect.objectContaining({ uri: 'file:///joined.mp4' }));
});

test('stopping while the camera is switching ends the recording and keeps the clip', async () => {
  await recordLocked();
  await flip();
  await endClip('file:///1.mov');
  await stop();
  await cameraReady();

  expect(mockCamera.recordAsync).toHaveBeenCalledTimes(1);
  expect(mockNav.navigate).toHaveBeenCalledWith('Preview', expect.objectContaining({ uri: 'file:///1.mov' }));
});

test('a failed join still hands every clip to Preview', async () => {
  await recordLocked();
  mockStitch.mockRejectedValue(new Error('export failed'));
  await flip();
  await endClip('file:///1.mov');
  await cameraReady();
  await stop();
  await endClip('file:///2.mov');

  const { media } = mockNav.navigate.mock.calls.find(c => c[0] === 'Preview')![1];
  expect(media.map((m: any) => m.uri)).toEqual(['file:///1.mov', 'file:///2.mov']);
  // Each clip keeps its own start, so playback keeps them in order.
  expect(Date.parse(media[0].takenAt)).toBeLessThanOrEqual(Date.parse(media[1].takenAt));
});

test('a shot carries the moment of the shutter', async () => {
  await open();
  const before = Date.now();
  await takePhoto();
  await waitFor(() => expect(mockNav.navigate).toHaveBeenCalled());
  const taken = Date.parse(mockNav.navigate.mock.calls.find(c => c[0] === 'Preview')![1].takenAt);
  expect(taken).toBeGreaterThanOrEqual(before);
  expect(taken).toBeLessThanOrEqual(Date.now());
});

// iOS asks once. After that only Settings can grant it.
test('a camera that cannot be asked for again offers Settings', async () => {
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  mockGranted = false;
  mockCameraAnswer = { granted: false, canAskAgain: false };
  await open();
  await fireEvent.press(screen.getByText('Allow camera'));
  await fireEvent.press(await screen.findByText('Open Settings'));
  expect(openSettings).toHaveBeenCalled();
  expect(screen.queryByText('Allow camera')).toBeNull();
});

async function hold() {
  await fireEvent(shutter(), 'responderGrant', touch());
  await waitFor(() => expect(toast.get()).not.toBeNull());
  await fireEvent(shutter(), 'responderRelease', touch(0, 2));
}

test('holding with the microphone refused says so and links to Settings', async () => {
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  mockMic = mockMicAnswer = { granted: false, canAskAgain: false };
  await open();
  await hold();
  expect(toast.get()).toMatchObject({ kind: 'error', message: 'Capsule needs the microphone to record video.' });
  toast.get()!.action!.onPress();
  expect(openSettings).toHaveBeenCalled();
  expect(mockCamera.recordAsync).not.toHaveBeenCalled();
  expect(mockCamera.takePictureAsync).not.toHaveBeenCalled();
});

test('a microphone that can still be asked for has no Settings link, in Dual too', async () => {
  mockDual = true;
  mockMic = mockMicAnswer = { granted: false, canAskAgain: true };
  await open();
  await fireEvent.press(screen.getByLabelText('Turn Dual camera on'));
  await hold();
  expect(toast.get()!.message).toBe('Capsule needs the microphone to record video.');
  expect(toast.get()!.action).toBeUndefined();
  expect(mockDualCamera.recordAsync).not.toHaveBeenCalled();
});

test('a photo that fails says so', async () => {
  mockCamera.takePictureAsync.mockRejectedValueOnce(new Error('no frame'));
  await open();
  await takePhoto();
  await waitFor(() => expect(toast.get()?.message).toBe('Couldn’t take the photo. Try again.'));
  expect(reportError).toHaveBeenCalledWith(expect.any(Error), { where: 'Camera.takePhoto' });

  toast.clear();
  mockCamera.takePictureAsync.mockResolvedValueOnce(undefined as any);
  await takePhoto();
  await waitFor(() => expect(toast.get()?.message).toBe('Couldn’t take the photo. Try again.'));
  expect(mockNav.navigate).not.toHaveBeenCalled();
});

test('a recording that fails says so', async () => {
  mockCamera.recordAsync.mockRejectedValueOnce(new Error('disk'));
  await open();
  await hold();
  expect(toast.get()!.message).toBe('Couldn’t record the video. Try again.');
  expect(reportError).toHaveBeenCalledWith(expect.any(Error), { where: 'Camera.record' });
});

test('leaving the tab mid-recording is not reported as a failure', async () => {
  let fail: (e: Error) => void = () => {};
  mockCamera.recordAsync.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  mockCamera.stopRecording.mockImplementation(() => {});
  await open();
  await fireEvent(shutter(), 'responderGrant', touch());
  await waitFor(() => expect(mockCamera.recordAsync).toHaveBeenCalled());
  await act(async () => { mockNav.focused = false; mockNav.emit(); });
  await act(async () => { fail(new Error('view gone')); });
  expect(toast.get()).toBeNull();
});

test('an empty clip from a flip, or a failure after a saved clip, stays quiet', async () => {
  const fail: ((e: Error) => void)[] = [];
  const failing = () => new Promise<{ uri: string }>((_, reject) => { fail.push(reject); });
  await recordLocked();
  await flip();
  await endClip('file:///1.mov');
  mockCamera.recordAsync.mockImplementationOnce(failing);
  await cameraReady();
  await act(async () => { fail[0](new Error('camera gone')); });
  expect(toast.get()).toBeNull();
  expect(mockNav.navigate).toHaveBeenCalledWith('Preview', expect.objectContaining({ uri: 'file:///1.mov' }));
});

// The message used to sit over the viewfinder through every later shot.
test("a Dual failure's message goes away at the next shot", async () => {
  mockDual = true;
  mockDualCamera.capturePhoto.mockRejectedValueOnce(new Error('lens busy')).mockResolvedValue({ uri: 'file:///d.jpg' });
  await open();
  await fireEvent.press(screen.getByLabelText('Turn Dual camera on'));
  await takePhoto();
  await waitFor(() => screen.getByText("Couldn't take the photo. Try again."));
  await takePhoto();
  await waitFor(() => expect(mockNav.navigate).toHaveBeenCalled());
  expect(screen.queryByText("Couldn't take the photo. Try again.")).toBeNull();
});

test('a Dual camera that cannot start toasts and falls back', async () => {
  mockDual = true;
  await open();
  await fireEvent.press(screen.getByLabelText('Turn Dual camera on'));
  await fireEvent(screen.getByTestId('dual'), 'initError', { nativeEvent: { message: 'no multicam' } });
  expect(screen.getByTestId('camera')).toBeTruthy();
  expect(toast.get()?.message).toBe("The two-camera mode didn't start. Using the back camera.");
  expect(screen.queryByText('no multicam')).toBeNull();
});

test('a photo that finishes after leaving the camera opens nothing', async () => {
  let finish: (v: { uri: string }) => void = () => {};
  mockCamera.takePictureAsync.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await open();
  await takePhoto();
  await act(async () => { mockNav.focused = false; mockNav.emit(); });
  await act(async () => { finish({ uri: 'file:///late.jpg' }); });
  expect(mockNav.navigate).not.toHaveBeenCalled();
});

test('closing Dual during a shot shows no error, and a shot that still lands is kept', async () => {
  mockDual = true;
  mockDualCamera.capturePhoto.mockRejectedValueOnce(Object.assign(new Error('view gone'), { code: 'ERR_VIEW_GONE' }));
  await open();
  await fireEvent.press(screen.getByLabelText('Turn Dual camera on'));
  await takePhoto();
  expect(screen.queryByText('view gone')).toBeNull();

  let finish: (v: { uri: string }) => void = () => {};
  mockDualCamera.capturePhoto.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await takePhoto();
  await fireEvent.press(screen.getByLabelText('Turn Dual camera off'));
  await act(async () => { finish({ uri: 'file:///d.jpg' }); });
  expect(mockNav.navigate).toHaveBeenCalledWith('Preview', expect.objectContaining({ uri: 'file:///d.jpg' }));
});

// A call or the lock button ends the clip while the finger is still down.
test('a recording that ends early goes to Preview, and the later release does nothing', async () => {
  mockCamera.stopRecording.mockImplementation(() => {});
  await open();
  await fireEvent(shutter(), 'responderGrant', touch());
  await waitFor(() => expect(mockCamera.recordAsync).toHaveBeenCalled());
  await endClip('file:///early.mov');
  expect(mockNav.navigate).toHaveBeenCalledWith('Preview', expect.objectContaining({ uri: 'file:///early.mov' }));

  await fireEvent(shutter(), 'responderRelease', touch(0, 5));
  expect(mockNav.navigate).toHaveBeenCalledTimes(1);
  expect(mockCamera.takePictureAsync).not.toHaveBeenCalled();
  expect(toast.get()).toBeNull();
});
