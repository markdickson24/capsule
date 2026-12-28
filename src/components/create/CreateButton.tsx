import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import PressableScale from '../PressableScale';
import LoadingBrand from '../LoadingBrand';
import { EASE_OUT, reduceMotion } from '../../lib/motion';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import { Camera, Lock } from '../capsule/CapsuleIcons';

const INK = '#0A0A0A';

/** MainButton's white pill, with a label that rolls when it changes. */
export default function CreateButton({ label, icon, onPress, loading = false, disabled = false }: {
  label: string;
  icon?: 'lock' | 'camera';
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  const Icon = icon === 'lock' ? Lock : icon === 'camera' ? Camera : null;
  const off = loading || disabled;
  return (
    <PressableScale
      style={[styles.button, disabled && styles.disabled]}
      scaleTo={0.97}
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: loading }}
    >
      {loading ? (
        <LoadingBrand size="small" color={INK} />
      ) : (
        <>
          {Icon ? <Icon size={18} color={INK} /> : null}
          <RollingLabel text={label} />
        </>
      )}
    </PressableScale>
  );
}

/** RollingText's roll, centred: that one pins the leaving text to an edge. */
function RollingLabel({ text }: { text: string }) {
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
        style={[styles.label, {
          opacity: t,
          transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
        }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {text}
      </Animated.Text>
      {from !== null && (
        <Animated.Text
          key={`out ${from}`}
          style={[styles.label, styles.leaving, {
            opacity: t.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: 'clamp' }),
            transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -18] }) }],
          }]}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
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
    minHeight: 52, borderRadius: 26, overflow: 'hidden', paddingHorizontal: 18, backgroundColor: '#FFFFFF',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  disabled: { opacity: 0.5 },
  labelBox: { flexShrink: 1 },
  label: { fontSize: 17, fontWeight: '700', textAlign: 'center', color: INK },
  // Wider than the new label, so a longer old one isn't cut to its width.
  leaving: { position: 'absolute', top: 0, left: -100, right: -100 },
});
