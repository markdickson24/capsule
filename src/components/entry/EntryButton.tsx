import React from 'react';
import { StyleProp, StyleSheet, Text, ViewStyle } from 'react-native';
import LoadingBrand from '../LoadingBrand';
import PressableScale from '../PressableScale';
import { GoogleG } from './EntryIcons';

export default function EntryButton({
  label, onPress, variant = 'accent', height = 56, color = '#FC6A5B', textColor = '#FFFFFF', loading = false, disabled = false, style,
}: {
  label: string;
  onPress: () => void;
  variant?: 'accent' | 'dark' | 'google';
  height?: number;
  /** Fill and label of the accent variant, for the user's theme. */
  color?: string;
  textColor?: string;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const labelColor = variant === 'accent' ? textColor : '#FFFFFF';
  return (
    <PressableScale
      style={[
        styles.button, { height },
        variant === 'accent' && { backgroundColor: color },
        variant === 'dark' && styles.dark,
        variant === 'google' && styles.google,
        disabled && styles.disabled,
        style,
      ]}
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
    >
      {loading ? (
        <LoadingBrand size="small" color={labelColor} />
      ) : (
        <>
          {variant === 'google' && <GoogleG size={20} />}
          <Text
            style={[styles.label, variant === 'google' && styles.googleLabel, { color: labelColor }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.3}
          >
            {label}
          </Text>
        </>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 100, paddingHorizontal: 12 },
  dark: { backgroundColor: '#242424', borderWidth: 1, borderColor: '#2A2A2A' },
  google: { backgroundColor: '#242424' },
  disabled: { opacity: 0.5 },
  label: { flexShrink: 1, fontSize: 17, fontWeight: '700' },
  googleLabel: { fontWeight: '600' },
});
