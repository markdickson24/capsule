import React from 'react';
import { StyleProp, StyleSheet, Text, ViewStyle } from 'react-native';
import PressableScale from './PressableScale';
import LoadingBrand from './LoadingBrand';
import { MAX_FONT_SCALE } from '../lib/uiTokens';

const TONES = {
  primary: { fill: '#FFFFFF', label: '#0A0A0A' },
  secondary: { fill: '#2A2A2A', label: '#FFFFFF' },
  destructive: { fill: '#FF3B30', label: '#FFFFFF' },
  plain: { fill: 'transparent', label: '#FFFFFF' },
};

/** The app's one main button. */
export default function MainButton({ label, onPress, tone = 'primary', loading = false, disabled = false, icon, accessibilityLabel, style }: {
  label: string;
  onPress: () => void;
  tone?: keyof typeof TONES;
  loading?: boolean;
  disabled?: boolean;
  /** Left of the label. */
  icon?: React.ReactNode;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { fill, label: color } = TONES[tone];
  const off = disabled || loading;
  return (
    <PressableScale
      style={[styles.button, { backgroundColor: fill }, disabled && styles.disabled, style]}
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy: loading }}
    >
      {loading ? <LoadingBrand size="small" color={color} /> : (
        <>
          {icon}
          <Text style={[styles.label, { color }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {label}
          </Text>
        </>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 52, borderRadius: 26, paddingHorizontal: 18, flexDirection: 'row', gap: 8,
    alignItems: 'center', justifyContent: 'center',
  },
  disabled: { opacity: 0.5 },
  label: { flexShrink: 1, fontSize: 17, fontWeight: '700' },
});
