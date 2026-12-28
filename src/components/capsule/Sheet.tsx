import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, LayoutChangeEvent, Modal, PanResponder, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets, initialWindowMetrics } from 'react-native-safe-area-context';
import { reduceMotion, SPRING, springTo } from '../../lib/motion';
import PressableScale from '../PressableScale';
import ToastHost from '../ToastHost';
import { Close } from './CapsuleIcons';

/**
 * The capsule screen's bottom sheet. Springs up like Home, follows the finger
 * from its handle/header, and unmounts only once it is off screen.
 *
 * It travels its own height, not the screen's: a short sheet would otherwise
 * cross what you can see of it in three or four frames.
 *
 * iOS refuses to present a second Modal while one is up: open the next one
 * from `onClosed`, or render it inside `children` / `overlay`.
 */
export default function Sheet({ visible, onClose, onShown, onClosed, title, subtitle, header, tall = false, locked = false, overlay, children }: {
  visible: boolean;
  onClose: () => void;
  /** The system really put the sheet up; never called if iOS refused to. */
  onShown?: () => void;
  onClosed?: () => void;
  title?: string;
  subtitle?: string;
  /** Replaces the title row (e.g. back + close). */
  header?: React.ReactNode;
  /** Fixed at Figma's 782 of 852; otherwise it hugs its content up to that. */
  tall?: boolean;
  /** Can't be dismissed for now: something is working. */
  locked?: boolean;
  /** Drawn above the sheet, inside the same Modal: nested viewers, confirms. */
  overlay?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const shown = useRef(new Animated.Value(0)).current; // 0 off screen, 1 open
  const drag = useRef(new Animated.Value(0)).current;
  const travel = useRef(new Animated.Value(height)).current; // the sheet's own height
  const grow = useRef(new Animated.Value(0)).current; // eases a change of height
  const body = useRef<any>(null);
  const size = useRef(0);
  const presented = useRef(false);
  const opened = useRef(false);
  const flick = useRef(0); // pt/s the finger left it with
  const latest = useRef({ onClose, onShown, onClosed, locked });
  latest.current = { onClose, onShown, onClosed, locked };
  const dismiss = useCallback(() => { if (!latest.current.locked) latest.current.onClose(); }, []);

  const finish = useCallback(() => {
    presented.current = false;
    opened.current = false;
    size.current = 0;
    setMounted(false);
    if (Platform.OS !== 'ios') latest.current.onClosed?.();
  }, []);

  useEffect(() => {
    if (visible) {
      if (mounted) { springTo(shown, 1, 'morph'); springTo(drag, 0, 'morph'); } // reopened while closing
      else setMounted(true);
      return;
    }
    if (!mounted) return;
    const velocity = size.current ? -flick.current / size.current : 0;
    flick.current = 0;
    if (reduceMotion()) { shown.setValue(0); finish(); return; }
    if (size.current) travel.setValue(size.current);
    // A spring, so it eases away from rest and keeps the finger's speed.
    Animated.spring(shown, {
      toValue: 0, velocity, ...SPRING.leave, overshootClamping: true,
      restDisplacementThreshold: 0.006, restSpeedThreshold: 0.15, useNativeDriver: true,
    }).start(({ finished }) => { if (finished) finish(); });
  }, [visible]);

  // Once the Modal is up and the sheet has a height, whichever comes last.
  const open = useCallback(() => {
    if (opened.current || !presented.current || !size.current) return;
    opened.current = true;
    travel.setValue(size.current);
    springTo(shown, 1, 'morph');
  }, [shown, travel]);

  const onShow = useCallback(() => {
    drag.setValue(0);
    grow.setValue(0);
    shown.setValue(0);
    presented.current = true;
    open();
    latest.current.onShown?.();
  }, [drag, grow, shown, open]);

  // New contents of another height (friends loading, the QR code): the top edge
  // glides to its new place. Synchronous, so it never shows there first.
  useLayoutEffect(() => {
    if (!opened.current) return;
    body.current?.measureInWindow?.((_x: number, _y: number, _w: number, h: number) => {
      const change = h - size.current;
      if (!h || Math.abs(change) < 1) return;
      size.current = h;
      grow.setValue(change);
      springTo(grow, 0, 'morph');
    });
  });

  const pan = useMemo(() => PanResponder.create({
    // Taken on touch down: Modal claims any touch left unclaimed, and its
    // children are then never asked about the moves. Buttons still win.
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, g) => g.dy > 4 && g.dy > Math.abs(g.dx),
    onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (!latest.current.locked && (g.dy > 110 || g.vy > 0.9)) {
        flick.current = Math.max(0, g.vy) * 1000;
        latest.current.onClose();
      } else springTo(drag, 0, 'morph');
    },
    onPanResponderTerminate: () => springTo(drag, 0, 'morph'),
  }), [drag]);

  // The Modal is hidden, never removed: iOS only reports onDismiss for one that stays mounted.
  const { translateY, dim } = useMemo(() => {
    const away = Animated.add(Animated.multiply(Animated.subtract(1, shown), travel), drag);
    return {
      translateY: Animated.add(away, grow),
      // Follows the sheet, a drag included.
      dim: Animated.divide(away, travel).interpolate({ inputRange: [0, 1], outputRange: [1, 0], extrapolate: 'clamp' }),
    };
  }, [shown, travel, drag, grow]);
  return (
    <Modal
      visible={mounted}
      transparent
      statusBarTranslucent
      animationType="none"
      onShow={onShow}
      onRequestClose={dismiss}
      onDismiss={() => latest.current.onClosed?.()}
    >
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: dim }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityRole="button" accessibilityLabel="Close" />
        </Animated.View>
        <View style={styles.dock} pointerEvents="box-none">
          {/* Under the sheet's bottom edge, for when it glides to a smaller size. */}
          <Animated.View style={[styles.under, { transform: [{ translateY }] }]} />
          <Body
            innerRef={body}
            onLayout={e => { size.current = e.nativeEvent.layout.height; open(); }}
            style={[tall ? { height: height * (782 / 852) } : { maxHeight: height * (782 / 852) }, { transform: [{ translateY }] }]}
          >
            <View {...pan.panHandlers} hitSlop={GRAB}>
              <View style={styles.handle} />
              {header ?? (title ? (
                <View style={styles.header}>
                  <View style={styles.titles}>
                    <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={1.3} accessibilityRole="header">{title}</Text>
                    {subtitle ? <Text style={styles.subtitle} maxFontSizeMultiplier={1.3}>{subtitle}</Text> : null}
                  </View>
                  <SheetClose onPress={dismiss} />
                </View>
              ) : null)}
            </View>
            {children}
          </Body>
        </View>
        {/* The app's own toasts are behind this Modal. */}
        {visible && <ToastHost />}
        {overlay}
      </SafeAreaProvider>
    </Modal>
  );
}

// Covers the sheet's own padding, so its very top edge can be grabbed too.
const GRAB = { top: 10, bottom: 8, left: 16, right: 16 };

function Body({ style, innerRef, onLayout, children }: {
  style: any; innerRef: React.Ref<any>; onLayout: (e: LayoutChangeEvent) => void; children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Animated.View ref={innerRef} onLayout={onLayout} style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 8, 24) }, style]}>
      {children}
    </Animated.View>
  );
}

export function SheetClose({ onPress }: { onPress: () => void }) {
  return (
    <PressableScale style={styles.close} onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
      <Close size={16} color="#FFFFFF" />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: 'rgba(0,0,0,0.65)' },
  dock: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end' },
  under: { position: 'absolute', left: 0, right: 0, bottom: -400, height: 401, backgroundColor: '#1A1A1A' },
  sheet: {
    backgroundColor: '#1A1A1A', borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingTop: 10, paddingHorizontal: 16, gap: 16, overflow: 'hidden',
  },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: '#444444', marginBottom: 16 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  titles: { flex: 1, gap: 2 },
  title: { fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
  subtitle: { fontSize: 13, fontWeight: '500', color: '#888888' },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center' },
});
