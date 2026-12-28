import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Animated, AppState, Linking, StyleSheet, Text, View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import JoinCard, { JoinButtons, JoinError, JoinPill } from '../../components/join/JoinCard';
import PressableScale from '../../components/PressableScale';
import { Camera, Close } from '../../components/capsule/CapsuleIcons';
import { AlertCircle } from '../../components/PeopleIcons';
import { joinGroupConfirm } from '../../components/JoinGroupConfirm';
import { sessionStore } from '../../lib/sessionStore';
import { parseScannedCode } from '../../lib/groupInvite';
import { haptics } from '../../lib/haptics';
import { toast } from '../../lib/toast';
import { EASE_OUT, reduceMotion } from '../../lib/motion';
import { FULL_MESSAGE, fetchJoinPreview, joinCapsule } from '../../lib/joinCapsule';
import { JoinPreview, LOOKUP_ERRORS, LookupError, SCAN_CONNECTION_ERROR } from '../../lib/joinPreview';
import { AppStackParamList } from '../../types/navigation';

type Nav = NativeStackNavigationProp<AppStackParamList>;

/** The panel under the camera while scanning; the camera card takes the rest. */
const SCAN_PANEL = 152;
/** The same with camera access off. */
const OFF_PANEL = 232;
/** Corner frame inside the camera card: its height and distance from the card top. */
const FRAMES = {
  scanning: { height: 420, top: 141 },
  found: { height: 346, top: 78 },
  joinError: { height: 302, top: 50 },
};

export default function QRScannerScreen() {
  const navigation = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const { width, height: windowHeight } = useWindowDimensions();
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  // onBarcodeScanned fires per camera frame. `scanned` state can't guard the
  // second call in the same tick — setState is async, so both invocations read
  // the same stale `false` and we'd fire two RPCs (and potentially two joins).
  // A ref flips synchronously, so the second frame sees it immediately.
  const scanLock = useRef(false);
  const rearmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [preview, setPreview] = useState<JoinPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  // Same reason as scanLock: a second tap can land before `joining` renders.
  const joinLock = useRef(false);
  const [scanError, setScanError] = useState<LookupError | null>(null);
  const [joinError, setJoinError] = useState<{ message: string; full: boolean } | null>(null);
  // The code behind the error on screen; the camera keeps re-reading it.
  const failedCode = useRef<string | null>(null);
  const [cardHeight, setCardHeight] = useState(windowHeight - insets.top - SCAN_PANEL);
  const panelHeight = useRef(new Animated.Value(SCAN_PANEL)).current;
  const panelMeasured = useRef(false);

  // Coming back from Settings: the hook alone would not notice the new answer.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') getPermission();
    });
    return () => sub.remove();
  }, [getPermission]);

  function showScanError(error: LookupError, data: string) {
    setScanError(error);
    if (data !== failedCode.current) AccessibilityInfo.announceForAccessibility(`${error.title}. ${error.sub}`);
    failedCode.current = data;
    rearmAfterError();
  }

  // On error paths where no confirmation sheet renders, `scanned` would
  // otherwise stay true forever — onBarcodeScanned becomes undefined and the
  // camera can never scan again, despite the hint text inviting a retry.
  // Re-arm after a couple seconds so "Try again" is actually true.
  function rearmAfterError() {
    setLoading(false);
    if (rearmTimer.current) clearTimeout(rearmTimer.current);
    rearmTimer.current = setTimeout(() => {
      scanLock.current = false;
      setScanned(prev => (prev ? false : prev));
    }, 2000);
  }

  // A group code opens the app's join sheet; scan again once it has gone.
  const groupOpen = useRef(false);
  useEffect(() => joinGroupConfirm.subscribe(() => {
    if (!groupOpen.current || joinGroupConfirm.get().code) return;
    groupOpen.current = false;
    // Not at once: the camera may still be on the poster.
    rearmAfterError();
  }), []);

  // The re-arm timer outlives the screen if the user closes it inside the 2s
  // window; clear it so it can't fire against an unmounted component.
  useEffect(() => () => {
    if (rearmTimer.current) clearTimeout(rearmTimer.current);
  }, []);

  const handleScan = useCallback(async ({ data }: { data: string }) => {
    if (scanLock.current) return;
    scanLock.current = true;
    setScanned(true);
    // Clear any previous failure, or it renders over the next result:
    // scan a bad code then a good one and the card showed the stale error.
    // The same failed code keeps its error up, so it doesn't flicker.
    if (data !== failedCode.current) {
      haptics.selection();
      setScanError(null);
    }
    setJoinError(null);

    const code = parseScannedCode(data);
    if (!code) {
      showScanError(LOOKUP_ERRORS.badCode, data);
      return;
    }

    if (!sessionStore.get()) {
      // Previously a bare `return`: scanLock stayed set, onBarcodeScanned went
      // undefined, and the camera was dead for the rest of the screen's life
      // with no message explaining why.
      showScanError(LOOKUP_ERRORS.signedOut, data);
      return;
    }

    if (code.kind === 'group') {
      failedCode.current = null;
      setScanError(null);
      joinGroupConfirm.request(code.code, groupId => navigation.replace('GroupDetail', { groupId }));
      groupOpen.current = true;
      return;
    }

    setLoading(true);
    try {
      const found = await fetchJoinPreview(code.id);
      if (!found) {
        showScanError(LOOKUP_ERRORS.notFound, data);
        return;
      }
      failedCode.current = null;
      setScanError(null);
      setPreview(found);
      setLoading(false);
    } catch {
      showScanError(SCAN_CONNECTION_ERROR, data);
    }
  }, [scanned]);

  function openCapsule(capsuleId: string) {
    navigation.replace('CapsuleDetail', { capsuleId });
  }

  async function accept() {
    if (!preview || joinLock.current) return;
    const session = sessionStore.get();
    if (!session) return;

    joinLock.current = true;
    setJoining(true);
    setJoinError(null);
    const result = await joinCapsule(preview, session.user.id);
    if (result === 'joined') {
      haptics.success();
      openCapsule(preview.id);
      return;
    }
    const full = result === 'full';
    const message = full ? FULL_MESSAGE : "Couldn't join. Try again.";
    setJoinError({ message, full });
    AccessibilityInfo.announceForAccessibility(message);
    joinLock.current = false;
    setJoining(false);
  }

  function dismiss() {
    setPreview(null);
    setJoinError(null);
    scanLock.current = false;
    setScanned(false);
  }

  function openSettings() {
    Linking.openSettings().catch(() => toast.error("Couldn't open Settings."));
  }

  function onPanelLayout(height: number) {
    // The first measurement is where the screen starts, not a change to animate.
    if (!panelMeasured.current || reduceMotion()) panelHeight.setValue(height);
    else Animated.timing(panelHeight, { toValue: height, duration: 260, easing: EASE_OUT, useNativeDriver: false }).start();
    panelMeasured.current = true;
  }

  const off = !!permission && !permission.granted;
  const frame = preview ? (joinError ? FRAMES.joinError : FRAMES.found) : FRAMES.scanning;
  // On small phones the frame shrinks to fit under the close button.
  const frameHeight = off ? Math.min(260, cardHeight - 136) : Math.min(frame.height, cardHeight - 88);
  const frameTop = off
    ? (cardHeight - frameHeight) / 2
    : Math.min(frame.top, cardHeight - frameHeight - 20);
  const scale = { maxFontSizeMultiplier: 1.3 };

  return (
    <View style={[s.bg, { paddingTop: insets.top }]}>
      <View
        style={[s.card, off && s.cardOff]}
        onLayout={e => setCardHeight(e.nativeEvent.layout.height)}
      >
        {permission?.granted ? (
          <>
            <CameraView
              style={StyleSheet.absoluteFill}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={!scanned ? handleScan : undefined}
            />
            <View style={[StyleSheet.absoluteFill, s.tint]} pointerEvents="none" />
          </>
        ) : null}

        {permission ? (
          <View style={[s.frameRow, { top: frameTop }]} pointerEvents="none">
            <View style={[{ width: off ? 260 : Math.min(300, width - 48), height: frameHeight }, off && s.frameOff]}>
              {[s.cTL, s.cTR, s.cBL, s.cBR].map((corner, i) => (
                <View key={i} style={[s.corner, corner, { borderColor: off ? '#888888' : scanError ? '#FF3B30' : '#FFFFFF' }]} />
              ))}
              {off ? (
                <View style={s.cameraIcon}>
                  <Camera size={44} color="#888888" />
                </View>
              ) : null}
            </View>
          </View>
        ) : null}

        <PressableScale
          style={[s.close, off && s.closeOff]}
          onPress={() => navigation.goBack()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close scanner"
        >
          <Close size={20} color="#FFFFFF" />
        </PressableScale>
      </View>

      <Animated.View style={{ height: panelHeight }}>
        {permission ? (
          <View onLayout={e => onPanelLayout(e.nativeEvent.layout.height)}>
            {off ? (
              <View style={[s.offPanel, { paddingBottom: Math.max(insets.bottom - 4, 16) }]}>
                <View style={s.offText}>
                  <Text style={s.heading} {...scale}>Camera access needed</Text>
                  <Text style={s.sub} {...scale}>Allow camera access to scan Capsule QR codes.</Text>
                </View>
                <View style={s.offButton}>
                  {permission.canAskAgain
                    ? <JoinPill label="Allow camera" onPress={requestPermission} />
                    : <JoinPill label="Open Settings" onPress={openSettings} />}
                </View>
              </View>
            ) : preview ? (
              <View style={[s.found, { paddingBottom: Math.max(insets.bottom - 4, 16) }]}>
                <JoinCard preview={preview} />
                {joinError ? <JoinError message={joinError.message} /> : null}
                <JoinButtons
                  member={preview.alreadyMember}
                  joining={joining}
                  full={!!joinError?.full}
                  onAccept={accept}
                  onOpen={() => openCapsule(preview.id)}
                  onDismiss={dismiss}
                />
              </View>
            ) : (
              <View style={s.scanPanel}>
                {scanError ? (
                  <>
                    <View style={s.headingRow}>
                      <AlertCircle size={24} color="#FF3B30" />
                      <Text style={s.errorTitle} {...scale}>{scanError.title}</Text>
                    </View>
                    <Text style={s.sub} {...scale}>{scanError.sub}</Text>
                  </>
                ) : loading ? (
                  <View style={s.headingRow}>
                    <Text style={s.heading} {...scale}>Looking up capsule…</Text>
                    <ActivityIndicator color="#FFFFFF" />
                  </View>
                ) : (
                  <>
                    <Text style={s.heading} {...scale}>Scan to join</Text>
                    <Text style={s.sub} {...scale}>Point at a Capsule QR code</Text>
                  </>
                )}
              </View>
            )}
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

const CORNER = 26;
const STROKE = 4;
const RADIUS = 14;

const s = StyleSheet.create({
  bg: { flex: 1, backgroundColor: '#0A0A0A' },

  card: { flex: 1, borderRadius: 28, overflow: 'hidden', backgroundColor: '#000000' },
  cardOff: { backgroundColor: '#1A1A1A' },
  tint: { backgroundColor: 'rgba(0,0,0,0.3)' },
  close: {
    position: 'absolute', left: 16, top: 12, width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)',
  },
  closeOff: { backgroundColor: '#2A2A2A' },

  frameRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  frameOff: { opacity: 0.45 },
  corner: { position: 'absolute', width: CORNER, height: CORNER },
  cTL: { top: 0, left: 0, borderTopWidth: STROKE, borderLeftWidth: STROKE, borderTopLeftRadius: RADIUS },
  cTR: { top: 0, right: 0, borderTopWidth: STROKE, borderRightWidth: STROKE, borderTopRightRadius: RADIUS },
  cBL: { bottom: 0, left: 0, borderBottomWidth: STROKE, borderLeftWidth: STROKE, borderBottomLeftRadius: RADIUS },
  cBR: { bottom: 0, right: 0, borderBottomWidth: STROKE, borderRightWidth: STROKE, borderBottomRightRadius: RADIUS },
  cameraIcon: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },

  scanPanel: { minHeight: SCAN_PANEL, paddingTop: 24, paddingHorizontal: 20 },
  offPanel: { height: OFF_PANEL, paddingTop: 24 },
  offText: { paddingHorizontal: 20 },
  offButton: { marginTop: 'auto', marginHorizontal: 16 },
  found: { paddingTop: 14, paddingHorizontal: 16 },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heading: { fontSize: 26, lineHeight: 31, fontWeight: '800', letterSpacing: -0.4, color: '#FFFFFF' },
  errorTitle: { flex: 1, fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: -0.33, color: '#FFFFFF' },
  sub: { marginTop: 9, fontSize: 15, lineHeight: 21, fontWeight: '500', color: '#888888' },
});
