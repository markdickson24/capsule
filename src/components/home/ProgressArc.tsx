import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { EASE_OUT, reduceMotion } from '../../lib/motion';

/**
 * A ring that draws itself clockwise from 12 o'clock. Two rotating half-rings
 * behind half-width clips: SVG's strokeDashoffset can't use the native driver.
 */
export default function ProgressArc({ size, stroke, color, progress, delay = 0 }: {
  size: number;
  stroke: number;
  color: string;
  progress: number;
  delay?: number;
}) {
  const target = Math.max(0, Math.min(1, progress));
  const t = useRef(new Animated.Value(reduceMotion() ? target : 0)).current;
  useEffect(() => {
    if (reduceMotion()) { t.setValue(target); return; }
    Animated.timing(t, { toValue: target, duration: 900, delay, easing: EASE_OUT, useNativeDriver: true }).start();
  }, [target]);

  const half = size / 2;
  const box = { position: 'absolute' as const, top: 0, width: size, height: size };
  const ring = { ...box, borderRadius: half, borderWidth: stroke, borderColor: color };
  const right = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-180deg', '0deg', '0deg'] });
  const left = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-180deg', '-180deg', '0deg'] });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[styles.clip, { left: half, width: half, height: size }]}>
        <Animated.View style={[box, { left: -half, transform: [{ rotate: right }] }]}>
          <View style={[styles.clip, { left: half, width: half, height: size }]}>
            <View style={[ring, { left: -half }]} />
          </View>
        </Animated.View>
      </View>
      <View style={[styles.clip, { left: 0, width: half, height: size }]}>
        <Animated.View style={[box, { left: 0, transform: [{ rotate: left }] }]}>
          <View style={[styles.clip, { left: 0, width: half, height: size }]}>
            <View style={[ring, { left: 0 }]} />
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ clip: { position: 'absolute', top: 0, overflow: 'hidden' } });
