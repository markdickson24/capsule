import React, { useEffect, useRef, useState } from 'react';
import {
  Linking, Platform,
  View, Text, StyleSheet, PanResponder,
  TouchableOpacity, Animated, Dimensions, StyleProp, ViewStyle, useWindowDimensions,
} from 'react-native';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { haptics } from '../../lib/haptics';
import { useIsFocused, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { AppStackParamList, AppTabParamList } from '../../types/navigation';
import { useTheme } from '../../context/ThemeContext';
import InfoTooltip from '../../components/InfoTooltip';
import GlassButton from '../../components/camera/GlassButton';
import LockTrack from '../../components/camera/LockTrack';
import RecordShutter from '../../components/camera/RecordShutter';
import ZoomStops from '../../components/camera/ZoomStops';
import { Dual, Flash, FlashOff, Flip, Split } from '../../components/camera/CameraIcons';
import { Camera, Close, ImageIcon } from '../../components/capsule/CapsuleIcons';
import CapsulePickerSheet from '../../components/preview/CapsulePickerSheet';
import DestinationPill from '../../components/preview/DestinationPill';
import { useDestinations } from '../../hooks/useDestinations';
import { useEntitlements } from '../../hooks/useEntitlements';
import { cameraPill, cameraTarget, clampZoom, recordLimit } from '../../lib/cameraControls';
import { pickMedia } from '../../lib/pickMedia';
import { reportError } from '../../lib/sentry';
import { toast } from '../../lib/toast';
import MainButton from '../../components/MainButton';
import { hitSlopFor, MAX_FONT_SCALE } from '../../lib/uiTokens';
import { sessionStore } from '../../lib/sessionStore';
import { stitchVideos } from '../../../modules/expo-video-stitcher';
import {
  DualCameraView,
  isDualCameraSupported,
  type DualCameraViewRef,
  type DualCameraLayout,
} from '../../../modules/expo-dual-camera';

type CameraMode = 'back' | 'front' | 'dual';

// Live layout options for Dual mode, shown as a switcher over the dual preview.
const DUAL_LAYOUTS = [
  { value: 'sideBySide', label: 'Split', Icon: Split },
  { value: 'pip', label: 'PiP', Icon: Dual },
] satisfies { value: DualCameraLayout; label: string; Icon: typeof Split }[];

const CAMERA_COACH_SEEN_KEY = 'cap_camera_coach_seen';
const CAMERA_CAPTURES_KEY = 'cap_camera_captures';
// After this many successful captures the persistent idle hint retires — great
// for run one, chrome by run N. The recording-state copy still always shows.
const HINT_HIDE_AFTER = 3;

// Max video recording length, in seconds — applies to both single and dual capture.
const MAX_RECORD_SECONDS = 120;
const HOLD_THRESHOLD_MS = 300;
const DOUBLE_TAP_MS = 300;
// Snapchat-style drag-to-zoom: dragging up ~75% of the screen height adds 4× of
// zoom while recording.
const ZOOM_DRAG_FACTOR = 0.75;
const ZOOM_DRAG_RANGE = 4;
// Slide the shutter right by this many px while recording to arm the hands-free lock.
const LOCK_DRAG_X = 90;
// Horizontal movement beyond this suppresses vertical zoom to prevent accidental zooming
// while the finger starts a rightward lock-swipe.
const LOCK_DEADZONE_X = 20;

const { height: SCREEN_H } = Dimensions.get('screen');

function getPinchDistance(touches: ArrayLike<{ pageX: number; pageY: number }>) {
  const t = Array.from(touches);
  const dx = t[0].pageX - t[1].pageX;
  const dy = t[0].pageY - t[1].pageY;
  return Math.sqrt(dx * dx + dy * dy);
}

function warnNoMic(canAskAgain: boolean) {
  toast.error(
    'Capsule needs the microphone to record video.',
    canAskAgain === false ? { label: 'Settings', onPress: () => Linking.openSettings() } : undefined,
  );
}

function photoFailed(err: unknown) {
  reportError(err, { where: 'Camera.takePhoto' });
  toast.error('Couldn’t take the photo. Try again.');
}

/** A control that keeps its space while hidden, so nothing around it moves. */
function Slot({ hidden, style, children }: {
  hidden: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  return (
    <View
      style={[style, hidden && styles.hidden]}
      pointerEvents={hidden ? 'none' : 'box-none'}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
    >
      {children}
    </View>
  );
}

export default function CameraScreen() {
  const { accentColor, onAccentColor } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const route = useRoute<RouteProp<AppTabParamList, 'Camera'>>();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  // The route param is the remembered destination: CapsuleDetail's "Open Camera"
  // or the picker sheet sets it, and it lasts until the close button.
  const remembered = route.params?.targetCapsuleId;
  // Set only for a capsule that was already open when chosen. The list leaves
  // those out, so its absence there means nothing.
  const openedTitle = route.params?.openedTitle;
  const opened = openedTitle !== undefined;
  const { load, capsules, counts, reload } = useDestinations(opened ? undefined : remembered);
  useEffect(() => {
    if (isFocused) reload();
  }, [isFocused, reload]);
  // Forget a remembered capsule that a loaded list doesn't have (unlocked since).
  useEffect(() => {
    if (load === 'ready' && remembered && !opened && !capsules.some(c => c.id === remembered)) {
      navigation.setParams({ targetCapsuleId: undefined } as any);
    }
    // Not on `remembered`: a just-created capsule arrives over a list that doesn't have it yet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, capsules]);
  const target = cameraTarget(remembered, load, capsules, opened);
  // goToPreview runs from long-lived closures (a recording can outlast many
  // renders and a list load), so it reads the destination as it is by then.
  const targetRef = useRef(target);
  targetRef.current = target;
  const [showPicker, setShowPicker] = useState(false);
  const { isPro, loading: entitlementsLoading } = useEntitlements();

  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const [cameraMode, setCameraMode] = useState<CameraMode>('back');
  const [dualError, setDualError] = useState<string | null>(null);
  const [dualLayout, setDualLayout] = useState<DualCameraLayout>('sideBySide');
  const [flash, setFlash] = useState<'on' | 'off'>('off');
  const [capturing, setCapturing] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  // Display factor: 1 is the main lens.
  const [zoom, setZoom] = useState(1);
  // Lowest factor the back camera reports; only iOS with an ultra-wide goes below 1.
  const [backMinZoom, setBackMinZoom] = useState(1);
  // Hands-free lock: true once the user slides right and releases while recording.
  const [locked, setLocked] = useState(false);
  // lockArmed: finger has slid past LOCK_DRAG_X but hasn't released yet (shows affordance highlight).
  const [lockArmed, setLockArmed] = useState(false);
  // First-run gesture coach: hold-to-record/slide-to-lock/double-tap-flip are
  // all invisible until stumbled upon, and only the always-on hint text below
  // the shutter currently explains any of it. Shown once per install.
  const [showCoach, setShowCoach] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(CAMERA_COACH_SEEN_KEY).then(seen => {
      if (!seen) setShowCoach(true);
    });
  }, []);
  function dismissCoach() {
    setShowCoach(false);
    AsyncStorage.setItem(CAMERA_COACH_SEEN_KEY, '1').catch(() => {});
  }

  // Persistent-hint retirement counter (see HINT_HIDE_AFTER).
  const [captureCount, setCaptureCount] = useState(HINT_HIDE_AFTER);
  useEffect(() => {
    AsyncStorage.getItem(CAMERA_CAPTURES_KEY).then(v => {
      setCaptureCount(v ? parseInt(v, 10) || 0 : 0);
    });
  }, []);
  // Single chokepoint for every successful capture → Preview: counts the
  // capture (retiring the idle hint) and navigates. Replaces all direct
  // navigation.navigate('Preview', …) calls in the capture paths.
  function goToPreview(params: any) {
    // A capture can finish after the user has left the camera: don't pull them back.
    if (!focusedRef.current) return;
    setCaptureCount(c => {
      const next = c + 1;
      AsyncStorage.setItem(CAMERA_CAPTURES_KEY, String(next)).catch(() => {});
      return next;
    });
    navigation.navigate('Preview', { ...params, targetCapsuleId: targetRef.current });
  }

  const focusedRef = useRef(isFocused);
  focusedRef.current = isFocused;

  // The single-camera CameraView only knows front/back; Dual swaps in DualCameraView.
  const facing: 'front' | 'back' = cameraMode === 'front' ? 'front' : 'back';
  const isDual = cameraMode === 'dual';
  const minZoom = facing === 'back' ? backMinZoom : 1;

  const cameraRef = useRef<CameraView>(null);
  const dualRef = useRef<DualCameraViewRef>(null);
  const isRecordingRef = useRef(false);
  const holdStarted = useRef(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // True for the lifetime of a shutter press (onPressIn → onPressOut/terminate).
  // startRecording/startDualRecording re-check this after every await that
  // precedes actually arming the recording (e.g. the mic-permission prompt) —
  // if the finger already lifted, nothing would ever stop a recording that
  // starts after the fact, so we bail out instead of stranding it.
  const pressActiveRef = useRef(false);
  const recordInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const maxDurationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef(0);
  // Mirror of `isDual` readable inside the single-creation PanResponder closure.
  const isDualRef = useRef(false);
  isDualRef.current = isDual;
  // Refs for lock state — readable inside single-creation PanResponder closures.
  const lockedRef = useRef(false);
  const willLockRef = useRef(false);
  const hasFiredLockHapticRef = useRef(false);
  // Set by the blur effect below when it force-stops an in-progress recording
  // because the tab lost focus. The in-flight recordAsync() promise inside
  // startRecording()/startDualRecording() can still settle after that force-stop
  // — this flag tells their tail not to navigate into Preview for a recording
  // the user already left. Reset at the start of each fresh recording.
  const abortedByBlurRef = useRef(false);

  // Multi-segment recording (flip during recording).
  const segmentsRef = useRef<string[]>([]);
  // Mirrors recordSeconds for reads inside callbacks without stale closure risk.
  const recordSecondsRef = useRef(0);
  // Wall clock (recordSecondsRef) is what the on-screen timer shows, but it keeps
  // ticking through every camera flip — and a flip records nothing: the segment
  // is stopped and saved, then the loop waits for the other camera. Charging that dead
  // time against the recording budget shortened how much footage a flip-heavy
  // take could hold. This accumulates only time actually spent inside
  // recordAsync.
  const recordedMsRef = useRef(0);
  // Set by flipCameraDuringRecording before stopRecording so the segment loop
  // knows to continue rather than finalize.
  const pendingFlipRef = useRef(false);
  // Set by stopRecording. A stop can land while the camera is switching, when no
  // clip is running for the native stop to end.
  const stopRequestedRef = useRef(false);
  // Ends the segment loop's wait for the new camera; null when not switching.
  const flipReadyRef = useRef<(() => void) | null>(null);

  // Mirrors `facing` for use inside the single-creation viewfinderResponder.
  const facingRef = useRef<'front' | 'back'>('back');
  facingRef.current = facing;
  // Latest-handler ref so viewfinderResponder can call the current flipCamera closure.
  const flipCameraRef = useRef<() => void>(() => {});

  // Zoom refs — used inside PanResponder closure (no re-render needed for raw tracking)
  const zoomRef = useRef(1);
  const minZoomRef = useRef(1);
  minZoomRef.current = minZoom;
  const lastPinchDistance = useRef<number | null>(null);
  const isPinching = useRef(false);
  // Zoom level captured when the shutter is pressed, so drag-to-zoom is relative.
  const dragStartZoom = useRef(1);
  // True for a shutter touch that began while locked: it only stops the recording.
  const stopTouch = useRef(false);

  const flashOpacity = useRef(new Animated.Value(0)).current;

  // Clamp and apply a zoom factor. Only touches refs and stable setters, so it's
  // safe to call from the single-creation PanResponders.
  function applyZoom(factor: number) {
    const z = clampZoom(factor, minZoomRef.current);
    zoomRef.current = z;
    setZoom(z);
  }

  // Every camera change goes through here: each camera starts again at 1×.
  function changeCamera(next: CameraMode) {
    setCameraMode(next);
    zoomRef.current = 1;
    dragStartZoom.current = 1;
    setZoom(1);
  }

  function triggerCaptureFlash() {
    flashOpacity.setValue(1);
    Animated.timing(flashOpacity, { toValue: 0, duration: 120, useNativeDriver: true }).start();
  }

  async function takePhoto() {
    if (!cameraRef.current || capturing) return;
    triggerCaptureFlash();
    haptics.medium();
    setCapturing(true);
    const takenAt = new Date().toISOString();
    setDualError(null);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.88, skipProcessing: false });
      if (!photo?.uri) throw new Error('no photo uri');
      // Go straight to Preview with the raw capture — no resize/spinner here, so
      // it feels instant. The background upload queue resizes to 1920px at upload
      // time (uploadQueue.prepareForUpload → resizeForUpload), so nothing is
      // skipped, just deferred to where there's already progress UI.
      goToPreview({ uri: photo.uri, mediaType: 'photo', takenAt });
    } catch (err) {
      if (focusedRef.current) photoFailed(err);
    } finally {
      setCapturing(false);
    }
  }

  // Dual mode tap: fire both lenses, composite into one JPEG, resize, then Preview.
  async function captureDualPhoto() {
    if (!dualRef.current || capturing) return;
    triggerCaptureFlash();
    haptics.medium();
    setCapturing(true);
    const takenAt = new Date().toISOString();
    setDualError(null);
    try {
      const res = await dualRef.current.capturePhoto();
      // Raw composite(s) straight to Preview — resize is deferred to the upload
      // queue (which resizes altUri too), so dual capture feels instant as well.
      goToPreview({ uri: res.uri, mediaType: 'photo', altUri: res.altUri, takenAt });
    } catch (e: any) {
      // ERR_VIEW_GONE: the Dual view was closed during the shot.
      if (e?.code !== 'ERR_VIEW_GONE') {
        setDualError("Couldn't take the photo. Try again.");
        reportError(e, { where: 'Camera.dualPhoto' });
      }
    } finally {
      setCapturing(false);
    }
  }

  async function startRecording() {
    if (!cameraRef.current || isRecordingRef.current) return;
    abortedByBlurRef.current = false;
    setDualError(null);
    if (!micPermission?.granted) {
      const result = await requestMicPermission();
      if (!result.granted) { warnNoMic(result.canAskAgain); return; }
      // The permission prompt can take several seconds to resolve — the user
      // may have already released the shutter while it was up. Don't arm a
      // recording that no gesture is left to stop.
      if (!pressActiveRef.current) { cleanupRecording(); return; }
    }
    isRecordingRef.current = true;
    segmentsRef.current = [];
    recordSecondsRef.current = 0;
    recordedMsRef.current = 0;
    pendingFlipRef.current = false;
    stopRequestedRef.current = false;
    setIsRecording(true);
    setRecordSeconds(0);
    recordInterval.current = setInterval(() => {
      // The native stop is ignored in the instant before a clip starts: ask again.
      if (stopRequestedRef.current || pendingFlipRef.current) cameraRef.current?.stopRecording();
      setRecordSeconds(s => {
        const next = s + 1;
        recordSecondsRef.current = next;
        return next;
      });
    }, 1000);
    maxDurationTimer.current = setTimeout(stopRecording, MAX_RECORD_SECONDS * 1000);

    // Segment loop: keeps recording across camera flips until the user stops or
    // the app-max total cap (MAX_RECORD_SECONDS) is reached.
    // When each clip started, in step with segmentsRef: a joined video takes the
    // first, and unjoined clips keep their own so they stay in order.
    const startedAt: string[] = [];
    let failure: unknown;
    while (isRecordingRef.current) {
      // Budget against footage actually captured, not wall-clock elapsed, so
      // flip gaps don't eat the cap.
      const remaining = MAX_RECORD_SECONDS - Math.floor(recordedMsRef.current / 1000);
      if (remaining <= 0) break;
      try {
        const segmentStart = Date.now();
        const video = await cameraRef.current!.recordAsync({ maxDuration: remaining });
        recordedMsRef.current += Date.now() - segmentStart;
        if (video?.uri) {
          segmentsRef.current.push(video.uri);
          startedAt.push(new Date(segmentStart).toISOString());
        }
      } catch (err) {
        // A flip right after a clip starts can leave it empty; carry on to the next.
        if (!pendingFlipRef.current) { failure = err; break; }
      }

      if (!pendingFlipRef.current || stopRequestedRef.current) break;
      pendingFlipRef.current = false;
      // Only now that the clip is saved: switching cameras while iOS is still
      // writing it can fail the recording and lose the clip.
      await switchCamera();
      if (stopRequestedRef.current) break;
    }

    const segments = segmentsRef.current;
    // Leaving the tab aborts on purpose; with a saved clip there is still something to show.
    if (failure && !abortedByBlurRef.current) {
      reportError(failure, { where: 'Camera.record' });
      if (segments.length === 0) toast.error('Couldn’t record the video. Try again.');
    }
    // If the tab lost focus while recordAsync() was still awaiting, the blur
    // effect below already force-stopped and cleaned up this recording — don't
    // navigate the user into Preview for a recording they've already left.
    if (segments.length > 0 && !abortedByBlurRef.current) {
      if (segments.length === 1) {
        // recordedMsRef, not the wall-clock timer: with a flip the timer counts
        // the dead lens-switch time too, so it overstates the file's real
        // length — which then feeds Preview's tier video-length gate.
        goToPreview({ uri: segments[0], mediaType: 'video', facing: facingRef.current, durationMs: recordedMsRef.current, takenAt: startedAt[0] });
      } else {
        let stitchedUri: string | null = null;
        try {
          const result = await stitchVideos(segments);
          stitchedUri = result.uri;
        } catch { /* native module not yet built, or stitching failed */ }

        if (stitchedUri) {
          goToPreview({ uri: stitchedUri, mediaType: 'video', facing: facingRef.current, durationMs: recordedMsRef.current, takenAt: startedAt[0] });
        } else {
          // Fallback: show all clips as a multi-item Preview so no segment is lost.
          // Per-segment duration is unknown here (recordSecondsRef is the TOTAL
          // recording length, not any one segment's) — omit durationMs so the
          // length gate fails open instead of misjudging a short segment as full-length.
          goToPreview({
            media: segments.map((uri, i) => ({ uri, mediaType: 'video' as const, takenAt: startedAt[i] })),
            source: 'camera',
          });
        }
      }
    }
    cleanupRecording();
  }

  function stopRecording() {
    stopRequestedRef.current = true;
    cameraRef.current?.stopRecording();
  }

  // Flip front ↔ back mid-recording. Only ends the current clip; the segment loop
  // switches the camera once that clip is saved, then records the next one.
  function flipCameraDuringRecording() {
    if (!isRecordingRef.current || isDualRef.current || flipReadyRef.current) return;
    pendingFlipRef.current = true;
    cameraRef.current?.stopRecording();
    haptics.light();
  }

  // Resolves when the other camera can record. iOS reports it through
  // onAvailableLensesChanged, so there the timer is only a fallback.
  function switchCamera() {
    return new Promise<void>(resolve => {
      const timer = setTimeout(() => flipReadyRef.current?.(), Platform.OS === 'ios' ? 1500 : 400);
      flipReadyRef.current = () => {
        clearTimeout(timer);
        flipReadyRef.current = null;
        resolve();
      };
      changeCamera(facingRef.current === 'back' ? 'front' : 'back');
    });
  }

  async function startDualRecording() {
    if (!dualRef.current || isRecordingRef.current) return;
    abortedByBlurRef.current = false;
    setDualError(null);
    if (!micPermission?.granted) {
      const result = await requestMicPermission();
      if (!result.granted) { warnNoMic(result.canAskAgain); return; }
      // Same race as startRecording: bail out if the finger already lifted
      // while the permission prompt was up.
      if (!pressActiveRef.current) { cleanupRecording(); return; }
    }
    isRecordingRef.current = true;
    recordSecondsRef.current = 0;
    setIsRecording(true);
    setRecordSeconds(0);
    recordInterval.current = setInterval(() => {
      setRecordSeconds(s => {
        const next = s + 1;
        recordSecondsRef.current = next;
        return next;
      });
    }, 1000);
    maxDurationTimer.current = setTimeout(stopDualRecording, MAX_RECORD_SECONDS * 1000);
    const takenAt = new Date().toISOString();
    try {
      const video = await dualRef.current.recordAsync({ maxDuration: MAX_RECORD_SECONDS });
      // If the tab lost focus while recordAsync() was still awaiting, the blur
      // effect below already force-stopped and cleaned up this recording —
      // don't navigate the user into Preview for a recording they've already left.
      if (video?.uri && !abortedByBlurRef.current) {
        goToPreview({ uri: video.uri, mediaType: 'video', durationMs: recordSecondsRef.current * 1000, takenAt });
      }
    } catch (e: any) {
      setDualError("Couldn't record the video. Try again.");
      reportError(e, { where: 'Camera.dualRecord' });
    }
    cleanupRecording();
  }

  function stopDualRecording() { dualRef.current?.stopRecording(); }

  // Called when the user taps the shutter while recording is locked hands-free.
  function handleLockedStop() {
    if (isDualRef.current) stopDualRecording();
    else stopRecording();
  }

  // If the tab loses focus mid-recording (e.g. the user switches tabs), the
  // native camera view unmounts (see the `isFocused &&` guards below) while
  // recordAsync()/dualRef's recordAsync may still be awaiting — expo-camera's
  // promise doesn't reliably settle once its view is torn down, so without
  // this the JS-side recording state (isRecordingRef, timers, shutter
  // animation) can be left stuck as if still recording even though nothing
  // is on screen. Dispatches to the same stop functions a manual tap-to-stop
  // uses, then forces the same state reset every recording path already
  // funnels through at the end, rather than waiting on a promise that may
  // never resolve.
  useEffect(() => {
    if (isFocused) return;
    if (!isRecordingRef.current) return;
    // Mark this recording as aborted so the in-flight recordAsync() promise's
    // tail (inside startRecording/startDualRecording) skips navigating into
    // Preview if/when it settles after this force-stop.
    abortedByBlurRef.current = true;
    if (isDualRef.current) stopDualRecording();
    else stopRecording();
    cleanupRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused]);

  function cleanupRecording() {
    isRecordingRef.current = false;
    lockedRef.current = false;
    willLockRef.current = false;
    hasFiredLockHapticRef.current = false;
    pendingFlipRef.current = false;
    // Unblock any pending flip-wait so the segment loop can exit cleanly.
    flipReadyRef.current?.();
    segmentsRef.current = [];
    recordSecondsRef.current = 0;
    setIsRecording(false);
    setLocked(false);
    setLockArmed(false);
    setRecordSeconds(0);
    if (recordInterval.current) { clearInterval(recordInterval.current); recordInterval.current = null; }
    if (maxDurationTimer.current) { clearTimeout(maxDurationTimer.current); maxDurationTimer.current = null; }
  }

  function onPressIn() {
    pressActiveRef.current = true;
    holdStarted.current = false;
    holdTimer.current = setTimeout(() => {
      holdStarted.current = true;
      if (isDualRef.current) startDualRecording();
      else startRecording();
    }, HOLD_THRESHOLD_MS);
  }

  async function onPressOut() {
    pressActiveRef.current = false;
    if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
    if (isDual) {
      if (holdStarted.current) stopDualRecording();
      else await captureDualPhoto();
      return;
    }
    if (holdStarted.current) stopRecording();
    else await takePhoto();
  }

  function toggleDual() {
    setDualError(null);
    changeCamera(isDual ? 'back' : 'dual');
  }

  function flipCamera() {
    if (isRecording) flipCameraDuringRecording();
    else changeCamera(facing === 'back' ? 'front' : 'back');
  }

  function close() {
    navigation.setParams({ targetCapsuleId: undefined, openedTitle: undefined } as any);
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('Tabs', { screen: 'Home' });
  }

  async function pickFromLibrary() {
    const media = await pickMedia('Camera.pickFromLibrary');
    if (media) navigation.navigate('Preview', { media, source: 'camera', targetCapsuleId: targetRef.current });
  }

  // Handles both pinch-to-zoom and double-tap-to-flip on the viewfinder.
  // All variables referenced inside are refs or stable useState setters — safe for a single-creation PanResponder.
  const viewfinderResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (e) => e.nativeEvent.touches.length >= 2,

    onPanResponderGrant: (e) => {
      if (isDualRef.current) return; // no pinch-zoom in dual
      if (e.nativeEvent.touches.length >= 2) {
        isPinching.current = true;
        lastPinchDistance.current = getPinchDistance(e.nativeEvent.touches);
      }
    },

    onPanResponderMove: (e) => {
      if (isDualRef.current) return; // no pinch-zoom in dual
      const { touches } = e.nativeEvent;
      if (touches.length >= 2) {
        isPinching.current = true;
        const dist = getPinchDistance(touches);
        if (lastPinchDistance.current !== null) {
          applyZoom(zoomRef.current * (dist / lastPinchDistance.current));
        }
        lastPinchDistance.current = dist;
      }
    },

    onPanResponderRelease: (_e, gesture) => {
      const wasPinching = isPinching.current;
      isPinching.current = false;
      lastPinchDistance.current = null;
      // Only treat as a tap if no pinch occurred and the finger barely moved
      if (!wasPinching && Math.abs(gesture.dx) < 8 && Math.abs(gesture.dy) < 8) {
        const now = Date.now();
        if (now - lastTapRef.current < DOUBLE_TAP_MS) {
          if (isDualRef.current && isRecordingRef.current) {
            // The layout is fixed once a Dual recording has started.
          } else if (isDualRef.current) {
            // In dual, double-tap flips the view format (split <-> picture-in-picture).
            setDualLayout(l => (l === 'sideBySide' ? 'pip' : 'sideBySide'));
          } else if (isRecordingRef.current) {
            // During recording, double-tap flips the camera mid-segment.
            flipCameraRef.current();
          } else {
            changeCamera(facingRef.current === 'back' ? 'front' : 'back');
          }
          lastTapRef.current = 0;
        } else {
          lastTapRef.current = now;
        }
      }
    },
  })).current;

  // Latest-handler refs so the single-creation PanResponders always invoke the
  // current closures, avoiding stale-closure bugs.
  const onPressInRef = useRef(onPressIn);
  const onPressOutRef = useRef(onPressOut);
  onPressInRef.current = onPressIn;
  onPressOutRef.current = onPressOut;
  const lockedStopRef = useRef(handleLockedStop);
  lockedStopRef.current = handleLockedStop;
  flipCameraRef.current = flipCameraDuringRecording;

  // Shutter gesture: press/hold drives photo vs. video (via onPressIn/onPressOut),
  // dragging up/down while recording zooms in/out (Snapchat-style),
  // and dragging right ≥ LOCK_DRAG_X arms the hands-free lock — releasing while armed
  // locks recording instead of stopping it. Once locked, a tap stops it.
  const shutterResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      stopTouch.current = lockedRef.current;
      if (stopTouch.current) return;
      dragStartZoom.current = zoomRef.current;
      willLockRef.current = false;
      hasFiredLockHapticRef.current = false;
      onPressInRef.current();
    },
    onPanResponderMove: (_e, gesture) => {
      if (stopTouch.current || !isRecordingRef.current) return;
      // Horizontal right: arm / disarm the lock affordance.
      if (gesture.dx >= LOCK_DRAG_X) {
        if (!willLockRef.current) {
          willLockRef.current = true;
          setLockArmed(true);
          if (!hasFiredLockHapticRef.current) {
            hasFiredLockHapticRef.current = true;
            haptics.selection();
          }
        }
      } else {
        if (willLockRef.current) {
          willLockRef.current = false;
          setLockArmed(false);
        }
        // Vertical drag = zoom, but only when the finger hasn't moved noticeably
        // rightward — prevents accidental zoom while starting a lock swipe.
        if (gesture.dx < LOCK_DEADZONE_X) {
          applyZoom(dragStartZoom.current - (gesture.dy / (SCREEN_H * ZOOM_DRAG_FACTOR)) * ZOOM_DRAG_RANGE);
        }
      }
    },
    onPanResponderRelease: () => {
      if (stopTouch.current) {
        lockedStopRef.current();
      } else if (isRecordingRef.current && willLockRef.current) {
        // Commit the lock: keep recording, switch to hands-free mode.
        lockedRef.current = true;
        setLocked(true);
        willLockRef.current = false;
        setLockArmed(false);
        hasFiredLockHapticRef.current = false;
        haptics.success();
      } else {
        onPressOutRef.current();
      }
    },
    onPanResponderTerminate: () => { if (!stopTouch.current) onPressOutRef.current(); },
  })).current;

  if (!cameraPermission) return <View style={styles.container} />;

  const closeButton = (
    <GlassButton label="Close camera" onPress={close}>
      <Close size={24} color="#FFFFFF" />
    </GlassButton>
  );

  if (!cameraPermission.granted) {
    return (
      <View style={styles.permContainer}>
        <View style={[styles.permClose, { top: insets.top + 12 }]}>{closeButton}</View>
        <Camera size={52} color="#888888" />
        <Text style={styles.permTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Camera access needed</Text>
        <Text style={styles.permSubtext} maxFontSizeMultiplier={MAX_FONT_SCALE}>Allow camera access to take photos and videos.</Text>
        {/* iOS asks once; after that only Settings can grant it. */}
        <MainButton
          label={cameraPermission.canAskAgain === false ? 'Open Settings' : 'Allow camera'}
          onPress={cameraPermission.canAskAgain === false ? () => Linking.openSettings() : requestCameraPermission}
          style={styles.permBtn}
        />
      </View>
    );
  }

  const formatTime = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
  const chosen = capsules.find(c => c.id === target);
  const limit = recordLimit(chosen, sessionStore.get()?.user.id, isPro, entitlementsLoading);
  const pill = cameraPill(target, load, capsules, target ? counts[target] : undefined, Date.now(), openedTitle);
  const noCapsules = load === 'ready' && capsules.length === 0 && !opened;
  const flashHidden = isDual || (isRecording && facing === 'front');

  function onPillPress() {
    if (load === 'error') reload();
    else if (noCapsules) navigation.navigate('CreateCapsule');
    else if (load === 'ready') setShowPicker(true);
  }

  function chooseCapsule(id: string) {
    // setParams merges, so the opened capsule's title has to be cleared by name.
    if (id !== target) navigation.setParams({ targetCapsuleId: id, openedTitle: undefined } as any);
    setShowPicker(false);
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom || 16 }]}>
      <View style={[styles.card, { maxHeight: (width * 16) / 9 }]}>
        {isFocused && !isDual && (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing={facing}
            flash={flash}
            enableTorch={flash === 'on' && isRecording && facing === 'back'}
            mode="video"
            // iOS takes the real factor; Android and web only know 0–1.
            zoomFactor={zoom}
            zoom={Math.max(0, (zoom - 1) / 4)}
            onAvailableLensesChanged={({ minZoomFactor }) => {
              if (minZoomFactor !== undefined) setBackMinZoom(minZoomFactor);
              flipReadyRef.current?.();
            }}
            mirror={facing === 'front'}
          />
        )}
        {isFocused && isDual && (
          <DualCameraView
            ref={dualRef}
            style={StyleSheet.absoluteFill}
            layout={dualLayout}
            mirrorFront
            onInitError={(e) => {
              // Hardware/permission failure — fall back to the single back camera.
              toast.error("The two-camera mode didn't start. Using the back camera.");
              reportError(new Error(e.nativeEvent.message), { where: 'Camera.dualInit' });
              changeCamera('back');
            }}
          />
        )}

        <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.55)', 'transparent']} style={styles.topScrim} />
        <LinearGradient pointerEvents="none" colors={['transparent', 'rgba(0,0,0,0.62)']} style={styles.bottomScrim} />

        {/* Viewfinder, under the controls — double-tap flips camera (single) or view format (dual); pinch zooms (single only) */}
        <View style={StyleSheet.absoluteFill} {...viewfinderResponder.panHandlers} />

        <View style={styles.topBar} pointerEvents="box-none">
          <Slot hidden={isRecording}>{closeButton}</Slot>
          <View style={styles.topCentre} pointerEvents="box-none">
            {isRecording ? (
              <View style={styles.timer}>
                <View style={styles.timerDot} />
                <Text style={styles.timerText} maxFontSizeMultiplier={1.3}>{formatTime(recordSeconds)}</Text>
                <Text style={[styles.timerText, styles.timerLimit]} maxFontSizeMultiplier={1.3}>/ {formatTime(limit)}</Text>
              </View>
            ) : (
              <DestinationPill
                glass
                title={pill.title}
                sub={pill.sub}
                loading={load === 'loading' && !opened}
                badge={noCapsules ? 'none' : load === 'error' || !target ? 'muted' : 'lock'}
                chevron={load === 'ready' && !noCapsules}
                // Clear of the 44pt button and its margin on each side.
                maxWidth={width - 2 * 72}
                onPress={onPillPress}
              />
            )}
          </View>
          <Slot hidden={flashHidden}>
            <GlassButton
              label={flash === 'on' ? 'Turn flash off' : 'Turn flash on'}
              onPress={() => setFlash(f => f === 'off' ? 'on' : 'off')}
            >
              {flash === 'on' ? <Flash size={24} /> : <FlashOff size={24} />}
            </GlassButton>
          </Slot>
        </View>

        {/* Single Dual-camera toggle (only where multi-cam is supported) */}
        {isDualCameraSupported && (
          <Slot hidden={isRecording} style={styles.dualRow}>
            <InfoTooltip
              title="Dual camera"
              body="Uses the front and back cameras at the same time. Double-tap the screen to switch between split and a small picture in the corner."
              size={16}
              color="rgba(255,255,255,0.5)"
            />
            <GlassButton label={isDual ? 'Turn Dual camera off' : 'Turn Dual camera on'} active={isDual} onPress={toggleDual}>
              <Dual size={24} color={isDual ? onAccentColor : '#FFFFFF'} />
            </GlassButton>
          </Slot>
        )}

        <View style={styles.bottom} pointerEvents="box-none">
          {dualError && <Text style={styles.dualError} maxFontSizeMultiplier={MAX_FONT_SCALE}>{dualError}</Text>}

          {isDual ? (
            /* Live layout switcher — disabled during recording */
            <View
              style={[styles.layoutSwitch, isRecording && { opacity: 0.35 }]}
              pointerEvents={isRecording ? 'none' : 'auto'}
            >
              {DUAL_LAYOUTS.map(({ value, label, Icon }) => {
                const active = value === dualLayout;
                const color = active ? onAccentColor : '#FFFFFF';
                return (
                  <TouchableOpacity
                    key={value}
                    style={[styles.layoutOption, active && { backgroundColor: accentColor }]}
                    activeOpacity={0.85}
                    hitSlop={hitSlopFor(44, 36)}
                    disabled={isRecording}
                    onPress={() => setDualLayout(value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Icon size={16} strokeWidth={2} color={color} />
                    <Text style={[styles.layoutOptionLabel, { color }]} maxFontSizeMultiplier={1.2}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : (
            <ZoomStops zoom={zoom} min={minZoom} onChange={applyZoom} />
          )}

          <View style={styles.shutterRow} pointerEvents="box-none">
            {/* One wrapper in every state, so the recording ring never remounts. */}
            <View
              {...shutterResponder.panHandlers}
              accessible
              accessibilityRole="button"
              accessibilityLabel={locked ? 'Stop recording' : 'Shutter. Tap for photo, hold for video'}
            >
              <RecordShutter
                state={!isRecording ? 'idle' : locked ? 'locked' : 'recording'}
                seconds={recordSeconds}
                limit={limit}
              />
            </View>
            {isRecording && (
              <View style={styles.lockTrack}>
                <LockTrack armed={lockArmed} locked={locked} />
              </View>
            )}
          </View>

          <Text style={styles.hint} numberOfLines={1} maxFontSizeMultiplier={1.2}>
            {isRecording
              ? (locked ? 'Hands-free · Tap to stop' : 'Slide right to lock · Release to stop')
              // Idle hint retires after a few captures; a space keeps the row
              // height stable so the shutter doesn't jump when it goes.
              : captureCount >= HINT_HIDE_AFTER ? ' '
                : isDual ? 'Double-tap to swap views' : 'Tap for photo · Hold for video'}
          </Text>
        </View>
      </View>

      <View style={styles.belowCard}>
        <Slot hidden={isRecording}>
          <GlassButton label="Choose from library" style={styles.solidButton} onPress={pickFromLibrary}>
            <ImageIcon size={24} color="#FFFFFF" />
          </GlassButton>
        </Slot>
        <Slot hidden={isDual}>
          <GlassButton label="Flip camera" style={styles.solidButton} onPress={flipCamera}>
            <Flip size={24} />
          </GlassButton>
        </Slot>
      </View>

      {/* White flash on capture */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.captureFlash, { opacity: flashOpacity }]}
      />

      {/* First-run gesture coach — tap anywhere to dismiss, shown once per install. */}
      {showCoach && (
        <TouchableOpacity
          style={[StyleSheet.absoluteFill, styles.coachOverlay]}
          activeOpacity={1}
          onPress={dismissCoach}
        >
          <View style={styles.coachCard}>
            <Text style={styles.coachLine} maxFontSizeMultiplier={MAX_FONT_SCALE}>Tap for photo</Text>
            <Text style={styles.coachLine} maxFontSizeMultiplier={MAX_FONT_SCALE}>Hold for video</Text>
            <Text style={styles.coachLine} maxFontSizeMultiplier={MAX_FONT_SCALE}>Slide right to lock</Text>
            <Text style={styles.coachDismiss} maxFontSizeMultiplier={MAX_FONT_SCALE}>Tap anywhere to start</Text>
          </View>
        </TouchableOpacity>
      )}

      <CapsulePickerSheet
        visible={showPicker}
        capsules={capsules}
        counts={counts}
        selected={new Set(target ? [target] : [])}
        newSub="Your shots can go in once it’s made"
        onToggle={chooseCapsule}
        onNew={() => navigation.navigate('CreateCapsule')}
        onClose={() => setShowPicker(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  card: { flex: 1, borderRadius: 28, overflow: 'hidden', backgroundColor: '#000000' },
  captureFlash: { backgroundColor: '#FFFFFF' },
  coachOverlay: {
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
  },
  coachCard: { alignItems: 'center', gap: 12, paddingHorizontal: 32 },
  coachLine: { color: '#FFFFFF', fontSize: 20, fontWeight: '700' },
  coachDismiss: { color: 'rgba(255,255,255,0.6)', fontSize: 14, marginTop: 16 },
  permContainer: {
    flex: 1, backgroundColor: '#0A0A0A',
    justifyContent: 'center', alignItems: 'center', gap: 12, paddingHorizontal: 40,
  },
  permClose: { position: 'absolute', left: 16 },
  permTitle: { fontSize: 22, fontWeight: '800', color: '#FFFFFF' },
  permSubtext: { fontSize: 15, color: '#888888', textAlign: 'center' },
  permBtn: { marginTop: 8, alignSelf: 'stretch' },
  hidden: { opacity: 0 },
  topScrim: { position: 'absolute', top: 0, left: 0, right: 0, height: 150 },
  bottomScrim: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 280 },
  topBar: {
    position: 'absolute', top: 12, left: 16, right: 16, height: 44,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  topCentre: { flex: 1, alignItems: 'center' },
  timer: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: '#FF3B30', borderRadius: 18,
    paddingVertical: 8, paddingLeft: 12, paddingRight: 14,
  },
  timerDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#FFFFFF' },
  timerText: { color: '#FFFFFF', fontWeight: '600', fontSize: 15, fontVariant: ['tabular-nums'] },
  timerLimit: { color: 'rgba(255,255,255,0.7)', fontWeight: '400' },
  dualRow: { position: 'absolute', top: 68, right: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 36, alignItems: 'center' },
  dualError: { color: '#FF3B30', fontSize: 12, textAlign: 'center', paddingHorizontal: 24, marginBottom: 8 },
  layoutSwitch: {
    flexDirection: 'row', gap: 2, padding: 4,
    borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.32)',
  },
  layoutOption: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    height: 36, borderRadius: 18, paddingLeft: 12, paddingRight: 14,
  },
  layoutOptionLabel: { fontWeight: '600', fontSize: 13 },
  shutterRow: {
    alignSelf: 'stretch', height: 96, marginTop: 24, marginBottom: 8,
    alignItems: 'center', justifyContent: 'center',
  },
  // Centred on the shutter: (96 - 44) / 2.
  lockTrack: { position: 'absolute', right: 20, top: 26 },
  hint: { color: 'rgba(255,255,255,0.78)', fontSize: 13, fontWeight: '500', lineHeight: 16 },
  belowCard: {
    height: 44, marginTop: 18, paddingHorizontal: 24,
    flexDirection: 'row', justifyContent: 'space-between',
  },
  solidButton: { backgroundColor: '#1A1A1A', borderColor: '#2A2A2A' },
});
