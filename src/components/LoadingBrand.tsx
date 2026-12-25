import React, { useEffect, useRef } from 'react';
import { View, Animated, StyleSheet, Easing, ViewStyle } from 'react-native';
import { CapsuleMark, CapsuleWordmark } from './brand/Logo';
import { useOpeningHeld } from './brand/useOpeningHeld';
import { reduceMotion } from '../lib/motion';

type Size = 'large' | 'medium' | 'small';

type Props = {
  size?: Size;
  color?: string;
  showText?: boolean;
  style?: ViewStyle | ViewStyle[];
};

// With the wordmark it shows alone; without it, the C fills the same height the
// old icon did, so button slots don't change.
const PRESETS: Record<Size, { markSize: number; wordWidth: number; defaultShowText: boolean }> = {
  large:  { markSize: 32, wordWidth: 150, defaultShowText: true },
  medium: { markSize: 22, wordWidth: 112, defaultShowText: true },
  // size="small" is the in-button variant: the C only.
  small:  { markSize: 18, wordWidth: 112, defaultShowText: false },
};

export default function LoadingBrand({
  size = 'large',
  color = '#FFFFFF',
  showText,
  style,
}: Props) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(0.9)).current;
  const preset = PRESETS[size];
  const includeText = showText ?? preset.defaultShowText;

  useEffect(() => {
    if (reduceMotion()) return;
    const loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(scale, { toValue: 1.06, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(scale, { toValue: 1,    duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.timing(opacity, { toValue: 1,   duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(opacity, { toValue: 0.9, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, scale]);

  return (
    <Animated.View style={[styles.row, { opacity, transform: [{ scale }] }, style]}>
      {includeText ? (
        <CapsuleWordmark width={preset.wordWidth} color={color} />
      ) : (
        <CapsuleMark size={preset.markSize} color={color} />
      )}
    </Animated.View>
  );
}

export function LoadingBrandScreen({ color }: { color?: string }) {
  // Behind the opening animation it stays blank, so it can't show in the fade.
  const held = useOpeningHeld();
  return (
    <View style={styles.fullScreen}>
      {!held && <LoadingBrand size="large" color={color} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  fullScreen: {
    flex: 1,
    backgroundColor: '#0A0A0A',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
