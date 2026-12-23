import React, { useEffect, useMemo, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { OccasionKey } from '../../lib/awardPool';
import { reduceMotion } from '../../lib/motion';
import { MOMENT_GRADIENTS } from '../../lib/onboardingFlow';

const black = (a: number) => `rgba(10,10,10,${a})`;
const FADES = {
  1: { colors: [black(0), black(0.15), black(0.9)], locations: [0, 0.4, 1] },
  2: { colors: [black(0), black(0.15), black(0.9)], locations: [0, 0.4, 1] },
  3: { colors: [black(0), black(0.6), black(0.9)], locations: [0.3, 0.75, 1] },
  4: { colors: [black(0), black(0.75), black(0.95)], locations: [0.3, 0.7, 1] },
} as const;

/** The moment's gradient, crossfading when it changes, under a fade to black. */
export default function OnboardingBackdrop({ occasion, step }: { occasion: OccasionKey; step: 1 | 2 | 3 | 4 }) {
  const [pair, setPair] = useState({ from: occasion, to: occasion });
  if (occasion !== pair.to) setPair({ from: pair.to, to: occasion });
  // Made during render, so the new colours never show at full strength for a frame.
  const t = useMemo(() => new Animated.Value(pair.from === pair.to || reduceMotion() ? 1 : 0), [pair]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      Animated.timing(t, { toValue: 1, duration: 250, useNativeDriver: true }).start();
    });
    return () => cancelAnimationFrame(frame);
  }, [t]);

  const gradient = (key: OccasionKey) => (
    <LinearGradient colors={MOMENT_GRADIENTS[key]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
  );
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {gradient(pair.from)}
      <Animated.View key={pair.to} style={[StyleSheet.absoluteFill, { opacity: t }]}>{gradient(pair.to)}</Animated.View>
      <LinearGradient colors={FADES[step].colors} locations={FADES[step].locations} style={StyleSheet.absoluteFill} />
    </View>
  );
}
