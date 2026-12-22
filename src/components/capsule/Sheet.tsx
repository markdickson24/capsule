import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, PanResponder, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets, initialWindowMetrics } from 'react-native-safe-area-context';
import { EASE_OUT, reduceMotion, springTo } from '../../lib/motion';
import PressableScale from '../PressableScale';
import ToastHost from '../ToastHost';
import { Close } from './CapsuleIcons';

/**
 * The capsule screen's bottom sheet. Springs up like Home, follows the finger
 * from its handle/header, and unmounts only once it is off screen.
 *
 * iOS refuses to present a second Modal while one is up: open the next one
 * from `onClosed`, or render it inside `children` / `overlay`.
 */
export default function Sheet({ visible, onClose, onClosed, title, subtitle, header, tall = false, overlay, children }: {
  visible: boolean;
  onClose: () => void;
  onClosed?: () => void;
  title?: string;
  subtitle?: string;
  /** Replaces the title row (e.g. back + close). */
  header?: React.ReactNode;
  /** Fixed at Figma's 782 of 852; otherwise it hugs its content up to that. */
  tall?: boolean;
  /** Drawn above the sheet, inside the same Modal: nested viewers, confirms. */
  overlay?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const shown = useRef(new Animated.Value(0)).current; // 0 off screen, 1 open
  const drag = useRef(new Animated.Value(0)).current;
  const latest = useRef({ onClose, onClosed });
  latest.current = { onClose, onClosed };

  const finish = useCallback(() => {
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
    Animated.timing(shown, { toValue: 0, duration: reduceMotion() ? 0 : 220, easing: EASE_OUT, useNativeDriver: true })
      .start(({ finished }) => { if (finished) finish(); });
  }, [visible]);

  const onShow = useCallback(() => {
    drag.setValue(0);
    shown.setValue(0);
    springTo(shown, 1, 'morph');
  }, [drag, shown]);

  const pan = useMemo(() => PanResponder.create({
    // Taken on touch down: Modal claims any touch left unclaimed, and its
    // children are then never asked about the moves. Buttons still win.
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, g) => g.dy > 4 && g.dy > Math.abs(g.dx),
    onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > 110 || g.vy > 0.9) latest.current.onClose();
      else springTo(drag, 0, 'enter');
    },
    onPanResponderTerminate: () => springTo(drag, 0, 'enter'),
  }), [drag]);

  // The Modal is hidden, never removed: iOS only reports onDismiss for one that stays mounted.
  const translateY = Animated.add(shown.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }), drag);
  return (
    <Modal
      visible={mounted}
      transparent
      statusBarTranslucent
      animationType="none"
      onShow={onShow}
      onRequestClose={onClose}
      onDismiss={() => latest.current.onClosed?.()}
    >
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: shown }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        </Animated.View>
        <View style={styles.dock} pointerEvents="box-none">
          <Body style={[tall ? { height: height * (782 / 852) } : { maxHeight: height * (782 / 852) }, { transform: [{ translateY }] }]}>
            <View {...pan.panHandlers} hitSlop={GRAB}>
              <View style={styles.handle} />
              {header ?? (title ? (
                <View style={styles.header}>
                  <View style={styles.titles}>
                    <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={1.3} accessibilityRole="header">{title}</Text>
                    {subtitle ? <Text style={styles.subtitle} maxFontSizeMultiplier={1.3}>{subtitle}</Text> : null}
                  </View>
                  <SheetClose onPress={onClose} />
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

function Body({ style, children }: { style: any; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return <Animated.View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 8, 24) }, style]}>{children}</Animated.View>;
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
