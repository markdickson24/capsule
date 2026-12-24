import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleProp, StyleSheet, TextStyle, View } from 'react-native';
import { EASE_OUT, reduceMotion } from '../lib/motion';

/**
 * Text that rolls when it changes: the old value leaves upwards as the new one
 * rises in. The value is created during render, not in an effect, so the new
 * text never flashes in place for a frame first.
 */
export default function RollingText({ text, style, distance, align = 'left', maxFontSizeMultiplier }: {
  text: string;
  style?: StyleProp<TextStyle>;
  distance: number;
  align?: 'left' | 'right';
  maxFontSizeMultiplier?: number;
}) {
  const shown = useRef(text);
  const { from, t } = useMemo(() => {
    const still = shown.current === text || reduceMotion();
    return { from: still ? null : shown.current, t: new Animated.Value(still ? 1 : 0) };
  }, [text]);

  useEffect(() => {
    shown.current = text;
    const anim = Animated.timing(t, { toValue: 1, duration: 340, easing: EASE_OUT, useNativeDriver: true });
    // Next frame: started now, it runs ahead of the views this render adds.
    const frame = requestAnimationFrame(() => anim.start());
    return () => { cancelAnimationFrame(frame); anim.stop(); };
  }, [t]);

  // Room to spare, or a longer old value would be cut to the new one's width.
  const side: TextStyle = align === 'right' ? { right: 0, left: -60, textAlign: 'right' } : { left: 0, right: -60 };
  return (
    <View>
      {/* Keyed: a reused view would show its old text with the new motion. */}
      <Animated.Text
        key={`in ${text}`}
        style={[style, {
          opacity: t,
          transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
        }]}
        numberOfLines={1}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
      >
        {text}
      </Animated.Text>
      {from !== null && (
        <Animated.Text
          key={`out ${from}`}
          style={[style, styles.leaving, side, {
            opacity: t.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: 'clamp' }),
            transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -distance] }) }],
          }]}
          numberOfLines={1}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {from}
        </Animated.Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ leaving: { position: 'absolute', top: 0 } });
