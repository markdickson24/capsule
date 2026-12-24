import React, { useEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, Animated, StyleProp, StyleSheet, TextStyle, View } from 'react-native';
import PressableScale from '../PressableScale';
import { useTheme } from '../../context/ThemeContext';
import { EASE_OUT, reduceMotion } from '../../lib/motion';
import { Camera, Lock } from '../capsule/CapsuleIcons';

/** The flow's main button. */
export default function CreateButton({ label, icon, onPress, loading = false, disabled = false }: {
  label: string;
  icon?: 'lock' | 'camera';
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const Icon = icon === 'lock' ? Lock : icon === 'camera' ? Camera : null;
  const off = loading || disabled;
  return (
    <PressableScale
      style={[styles.button, { backgroundColor: accentColor }, disabled && styles.disabled]}
      scaleTo={0.97}
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: loading }}
    >
      {loading ? (
        <ActivityIndicator color={onAccentColor} />
      ) : (
        <>
          {Icon ? <Icon size={18} color={onAccentColor} /> : null}
          <RollingLabel text={label} color={onAccentColor} />
        </>
      )}
    </PressableScale>
  );
}

/** RollingText's roll, centred: that one pins the leaving text to an edge. */
export function RollingLabel({ text, color, style }: { text: string; color: string; style?: StyleProp<TextStyle> }) {
  const shown = useRef(text);
  const { from, t } = useMemo(() => {
    const still = shown.current === text || reduceMotion();
    return { from: still ? null : shown.current, t: new Animated.Value(still ? 1 : 0) };
  }, [text]);

  useEffect(() => {
    shown.current = text;
    const anim = Animated.timing(t, { toValue: 1, duration: 340, easing: EASE_OUT, useNativeDriver: true });
    const frame = requestAnimationFrame(() => anim.start());
    return () => { cancelAnimationFrame(frame); anim.stop(); };
  }, [t]);

  return (
    <View style={styles.labelBox}>
      <Animated.Text
        key={`in ${text}`}
        style={[styles.label, style, {
          color,
          opacity: t,
          transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
        }]}
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
      >
        {text}
      </Animated.Text>
      {from !== null && (
        <Animated.Text
          key={`out ${from}`}
          style={[styles.label, style, styles.leaving, {
            color,
            opacity: t.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: 'clamp' }),
            transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -18] }) }],
          }]}
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {from}
        </Animated.Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    height: 56, borderRadius: 16, overflow: 'hidden', paddingHorizontal: 16,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  disabled: { opacity: 0.5 },
  labelBox: { flexShrink: 1 },
  label: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  // Wider than the new label, so a longer old one isn't cut to its width.
  leaving: { position: 'absolute', top: 0, left: -100, right: -100 },
});
