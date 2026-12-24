import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

const SIZE = 96;
const STROKE = 5.76;
const RADIUS = (SIZE - STROKE) / 2;
const LENGTH = 2 * Math.PI * RADIUS;
const RED = '#FF3B30';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Mounted only while recording, so every recording starts from an empty arc. */
function Ring({ progress }: { progress: number }) {
  const value = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.timing(value, {
      toValue: progress,
      duration: 1000,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [progress, value]);

  const circle = { cx: SIZE / 2, cy: SIZE / 2, r: RADIUS, strokeWidth: STROKE, fill: 'none' };
  return (
    // An SVG circle starts at 3 o'clock; turn it to start at 12.
    <Svg width={SIZE} height={SIZE} style={styles.ring}>
      <Circle {...circle} stroke="rgba(255,255,255,0.3)" />
      <AnimatedCircle
        {...circle}
        stroke={RED}
        strokeDasharray={LENGTH}
        strokeDashoffset={value.interpolate({ inputRange: [0, 1], outputRange: [LENGTH, 0] })}
      />
    </Svg>
  );
}

type Props = { state: 'idle' | 'recording' | 'locked'; seconds: number; limit: number };

/** Drawing only: the camera screen owns the gestures and the accessibility label. */
export default function RecordShutter({ state, seconds, limit }: Props) {
  return (
    <View style={styles.box} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {state === 'idle' ? (
        <View style={styles.idleRing}>
          <View style={styles.idleDisc} />
        </View>
      ) : (
        <>
          <Ring progress={Math.min(1, seconds / limit)} />
          <View style={state === 'locked' ? styles.stopSquare : styles.recordDisc} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  idleRing: {
    width: 84, height: 84, borderRadius: 42,
    borderWidth: 5, borderColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  idleDisc: { width: 66, height: 66, borderRadius: 33, backgroundColor: '#FFFFFF' },
  ring: { position: 'absolute', transform: [{ rotate: '-90deg' }] },
  recordDisc: { width: 62, height: 62, borderRadius: 31, backgroundColor: RED },
  stopSquare: { width: 30, height: 30, borderRadius: 7, backgroundColor: RED },
});
