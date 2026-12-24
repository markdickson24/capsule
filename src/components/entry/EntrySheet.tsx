import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Animated, Keyboard, PanResponder, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sheetBottomPadding } from '../../lib/keyboardOverlap';
import { reduceMotion, SPRING, springTo } from '../../lib/motion';
import PressableScale from '../PressableScale';
import { Close } from '../capsule/CapsuleIcons';
import { animateSheet, listenKeyboard } from './keyboard';

export type EntrySheetHandle = {
  /** Call before showing a field that focuses itself: the sheet holds its height until the keyboard moves. */
  expectKeyboard: () => void;
};

type Props = {
  /** Fills the screen behind everything. */
  backdrop?: React.ReactNode;
  /** Fills the room over the sheet, and moves with it. */
  above?: React.ReactNode;
  title: string;
  subtitle?: string;
  /** Without it there is no close button and no drag. */
  onClose?: () => void;
  headerRight?: React.ReactNode;
  extraBottom?: number;
  children: React.ReactNode | ((keyboardOpen: boolean) => React.ReactNode);
};

/**
 * The sign-in screens' sheet, docked over a backdrop. Not a Modal: it is the
 * screen. Moves and looks like capsule/Sheet, and lifts itself above the keyboard.
 * Changes of height are plain layout, animated by animateSheet().
 */
const EntrySheet = React.forwardRef<EntrySheetHandle, Props>(function EntrySheet(
  { backdrop, above, title, subtitle, onClose, headerRight, extraBottom = 0, children }, ref,
) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(0);
  const [held, setHeld] = useState<number>();
  const shown = useRef(new Animated.Value(0)).current; // 0 off screen, 1 open
  const drag = useRef(new Animated.Value(0)).current;
  const travel = useRef(new Animated.Value(height)).current; // the sheet's own height
  const size = useRef(0);
  const opened = useRef(false);
  const closing = useRef(false);
  const covered = useRef(0); // by the keyboard, as last reported
  const holding = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(onClose);
  latest.current = onClose;

  const follow = useCallback((duration?: number) => {
    clearTimeout(holding.current);
    holding.current = undefined;
    animateSheet(duration);
    setHeld(undefined);
    setKeyboard(covered.current);
  }, []);

  useEffect(() => {
    const stop = listenKeyboard((h, duration) => {
      covered.current = h;
      // One field leaving before the next takes focus must not drop the sheet.
      if (h === 0 && holding.current) return;
      follow(duration);
    });
    return () => { stop(); clearTimeout(holding.current); };
  }, []);

  useImperativeHandle(ref, () => ({
    expectKeyboard() {
      clearTimeout(holding.current);
      setHeld(size.current || undefined);
      holding.current = setTimeout(follow, 400); // a hardware keyboard never reports
    },
  }), []);

  function close(velocity = 0) {
    if (closing.current || !latest.current) return;
    closing.current = true;
    Keyboard.dismiss();
    if (reduceMotion()) { latest.current(); return; }
    Animated.spring(shown, {
      toValue: 0, velocity: size.current ? -velocity / size.current : 0, ...SPRING.leave, overshootClamping: true,
      restDisplacementThreshold: 0.006, restSpeedThreshold: 0.15, useNativeDriver: true,
    }).start(({ finished }) => { if (finished) latest.current?.(); });
  }

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !!latest.current,
    onMoveShouldSetPanResponder: (_, g) => !!latest.current && g.dy > 4 && g.dy > Math.abs(g.dx),
    onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > 110 || g.vy > 0.9) close(Math.max(0, g.vy) * 1000);
      else springTo(drag, 0, 'morph');
    },
    onPanResponderTerminate: () => springTo(drag, 0, 'morph'),
  }), []);

  const translateY = useMemo(
    () => Animated.add(Animated.multiply(Animated.subtract(1, shown), travel), drag),
    [shown, travel, drag],
  );

  return (
    <View style={styles.screen}>
      {backdrop}
      <View style={StyleSheet.absoluteFill}>
        {/* Only drops the keyboard: closing here would lose what was typed. */}
        <Pressable style={styles.above} onPress={Keyboard.dismiss} accessible={false}>{above}</Pressable>
        <Animated.View
          style={{ transform: [{ translateY }] }}
          onLayout={e => {
            size.current = e.nativeEvent.layout.height;
            if (opened.current) return;
            opened.current = true;
            // A frame later, so the native view is there to animate.
            requestAnimationFrame(() => {
              travel.setValue(size.current);
              springTo(shown, 1, 'morph');
            });
          }}
        >
          <View style={[styles.sheet, {
            minHeight: held,
            maxHeight: height - insets.top - 8,
            paddingBottom: sheetBottomPadding(keyboard, insets.bottom + 10 + extraBottom),
          }]}>
            <View {...pan.panHandlers}>
              <View style={styles.handle} />
              <Text
                style={[styles.title, (!!onClose || !!headerRight) && styles.titleBeside]}
                maxFontSizeMultiplier={1.3}
                accessibilityRole="header"
              >
                {title}
              </Text>
              {subtitle ? <Text style={styles.subtitle} maxFontSizeMultiplier={1.3}>{subtitle}</Text> : null}
              {headerRight || onClose ? (
                <View style={styles.right}>
                  {headerRight ?? (
                    <PressableScale style={styles.close} onPress={() => close()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
                      <Close size={16} color="#FFFFFF" />
                    </PressableScale>
                  )}
                </View>
              ) : null}
            </View>
            <ScrollView
              style={styles.scroll}
              keyboardShouldPersistTaps="handled"
              alwaysBounceVertical={false}
              showsVerticalScrollIndicator={false}
            >
              {typeof children === 'function' ? children(keyboard > 0) : children}
            </ScrollView>
          </View>
        </Animated.View>
      </View>
    </View>
  );
});

export default EntrySheet;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0A0A0A' },
  above: { flex: 1 },
  sheet: { backgroundColor: '#1A1A1A', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16 },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: '#4A4A4A', marginTop: 8 },
  title: { marginTop: 16, fontSize: 24, fontWeight: '800', letterSpacing: -0.24, color: '#FFFFFF' },
  titleBeside: { paddingRight: 44 },
  subtitle: { marginTop: 5, fontSize: 14, fontWeight: '500', color: '#888888' },
  right: { position: 'absolute', top: 24, right: 0 },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#242424', alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 0, flexShrink: 1 },
});
