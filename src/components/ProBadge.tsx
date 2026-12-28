import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../context/ThemeContext';

/**
 * Small "PRO" pill marking a Capsule Pro user. The caller decides whether to
 * render it (based on the subject's subscription_tier / isPro); this component
 * only draws the pill. Not a touchable — decorative status marker.
 */
export default function ProBadge({ size = 'sm' }: {
  size?: 'sm' | 'md';
  /** No effect: every badge is plain now. Kept for existing callers. */
  plain?: boolean;
}) {
  const { accentColor } = useTheme();
  const md = size === 'md';
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: `${accentColor}22` },
        md && styles.badgeMd,
      ]}
      accessible
      accessibilityLabel="Capsule Pro"
    >
      <Text style={[styles.text, { color: accentColor }]} maxFontSizeMultiplier={1.3}>
        PRO
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgeMd: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  text: { fontSize: 11, fontWeight: '700' },
});
