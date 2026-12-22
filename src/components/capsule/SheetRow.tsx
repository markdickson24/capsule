import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import { ChevronRight } from './CapsuleIcons';

/** One menu row: icon in a circle, label, optional second line and accessory. */
export default function SheetRow({ Icon, label, sub, destructive = false, chevron = false, onPress, accessory }: {
  Icon: React.ComponentType<{ size?: number; color?: string }>;
  label: string;
  sub?: string;
  destructive?: boolean;
  chevron?: boolean;
  onPress?: () => void;
  /** Sits outside the row's own touch target. */
  accessory?: React.ReactNode;
}) {
  const body = (
    <>
      <View style={[styles.circle, destructive && styles.circleRed]}>
        <Icon size={19} color={destructive ? '#FF3B30' : '#FFFFFF'} />
      </View>
      <View style={styles.text}>
        <Text style={[styles.label, destructive && styles.red]} maxFontSizeMultiplier={1.3}>{label}</Text>
        {sub ? <Text style={styles.sub} maxFontSizeMultiplier={1.3}>{sub}</Text> : null}
      </View>
      {chevron ? <ChevronRight size={16} color="#888888" /> : null}
    </>
  );
  return (
    <View style={styles.row}>
      {onPress ? (
        <PressableScale
          style={styles.main}
          scaleTo={0.98}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={sub ? `${label}, ${sub}` : label}
        >
          {body}
        </PressableScale>
      ) : (
        <View style={styles.main}>{body}</View>
      )}
      {accessory}
    </View>
  );
}

export function SheetDivider() {
  return <View style={styles.divider} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // One height with or without a second line, so a list reads evenly.
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
  circle: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center' },
  circleRed: { backgroundColor: '#3A1C1A' },
  text: { flex: 1, gap: 3 },
  label: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  red: { color: '#FF3B30' },
  sub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  divider: { height: 1, backgroundColor: '#2A2A2A' },
});
