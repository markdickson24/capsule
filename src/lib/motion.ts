import { useCallback, useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, LayoutAnimation } from 'react-native';

// Springy motion shared by Home and the tab bar. Everything runs on the native
// driver (transform/opacity only), so a busy JS thread can't make it stutter.
// With the system's Reduce Motion on, values jump straight to their end state.

let reduced = false;
AccessibilityInfo.isReduceMotionEnabled?.().then(v => { reduced = v; }).catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', v => { reduced = v; });
export const reduceMotion = () => reduced;

export const SPRING = {
  /** Finger down: quick, no bounce. */
  press: { stiffness: 600, damping: 40, mass: 1 },
  /** Finger up, icon pops: a visible bounce. */
  bounce: { stiffness: 420, damping: 14, mass: 0.8 },
  /** Things arriving on screen: one soft overshoot. */
  enter: { stiffness: 210, damping: 18, mass: 0.9 },
} as const;

export function springTo(value: Animated.Value, toValue: number, spring: keyof typeof SPRING, delay = 0) {
  if (reduced) { value.setValue(toValue); return; }
  Animated.spring(value, { toValue, delay, ...SPRING[spring], useNativeDriver: true }).start();
}

/** Squash on touch, bounce on release. Spread the handlers on the Pressable. */
export function usePressScale(to = 0.96) {
  const scale = useRef(new Animated.Value(1)).current;
  const onPressIn = useCallback(() => springTo(scale, to, 'press'), [scale, to]);
  const onPressOut = useCallback(() => springTo(scale, 1, 'bounce'), [scale]);
  return { scale, onPressIn, onPressOut };
}

/**
 * Springs in once, on mount. `enabled` is read only then: pass false for list
 * rows mounted by scrolling, which must be there already when they appear.
 */
export function useEntrance(index = 0, { y = 22, scale = 0.94, enabled = true } = {}) {
  const t = useRef(new Animated.Value(enabled && !reduced ? 0 : 1)).current;
  useEffect(() => {
    if (enabled) springTo(t, 1, 'enter', Math.min(index, 7) * 45);
  }, []);
  return {
    opacity: t.interpolate({ inputRange: [0, 0.6], outputRange: [0, 1], extrapolate: 'clamp' }),
    transform: [
      { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [y, 0] }) },
      { scale: t.interpolate({ inputRange: [0, 1], outputRange: [scale, 1] }) },
    ],
  };
}

export const EASE_OUT = Easing.out(Easing.cubic);

/** Call right before a state change that moves or reveals rows. */
export function animateNextLayout() {
  if (reduced) return;
  LayoutAnimation.configureNext({
    duration: 420,
    create: { type: 'easeInEaseOut', property: 'opacity' },
    update: { type: 'spring', springDamping: 0.78 },
    delete: { type: 'easeInEaseOut', property: 'opacity', duration: 160 },
  });
}
