import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { ChevronRightIcon } from './OutlineIcons';
import type { IconProps } from './home/HomeIcons';
import { MAX_FONT_SCALE } from '../lib/uiTokens';

/** A labelled group of rows on a rounded surface. */
export function ListCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.label} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>{label}</Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

export function ListRow({ icon: Icon, label, onPress, destructive, disabled, right }: {
  icon: React.ComponentType<IconProps>;
  label: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  /** Replaces the chevron, e.g. a spinner. */
  right?: React.ReactNode;
}) {
  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
    >
      <Icon size={20} color={destructive ? '#FF3B30' : '#888888'} />
      <Text style={[styles.rowLabel, destructive && styles.destructive]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{label}</Text>
      {right ?? <ChevronRightIcon size={18} color="#888888" />}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  label: { fontSize: 13, fontWeight: '600', color: '#888888' },
  card: { backgroundColor: '#1A1A1A', borderRadius: 16, overflow: 'hidden' },
  row: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowLabel: { flex: 1, fontSize: 16, color: '#FFFFFF' },
  destructive: { color: '#FF3B30' },
});
