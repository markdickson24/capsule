import React from 'react';
import { StyleSheet, Text } from 'react-native';
import PressableScale from '../PressableScale';
import { useTheme } from '../../context/ThemeContext';

/** A full-width button in one of the Preview screen's sheets. */
export default function SheetButton({ label, onPress, tone = 'secondary' }: {
  label: string;
  onPress: () => void;
  tone?: 'primary' | 'secondary' | 'destructive' | 'plain';
}) {
  const { accentColor, onAccentColor } = useTheme();
  return (
    <PressableScale
      style={[
        styles.button,
        tone === 'primary' && [styles.primary, { backgroundColor: accentColor }],
        tone === 'plain' && styles.plain,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text
        style={[styles.label, tone === 'primary' && { color: onAccentColor }, tone === 'destructive' && styles.red]}
        maxFontSizeMultiplier={1.3}
      >
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 52, borderRadius: 16, paddingHorizontal: 16, backgroundColor: '#2A2A2A',
    alignItems: 'center', justifyContent: 'center',
  },
  primary: { minHeight: 56 },
  plain: { backgroundColor: 'transparent' },
  label: { fontSize: 17, fontWeight: '700', color: '#FFFFFF', textAlign: 'center' },
  red: { color: '#FF3B30' },
});
