import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import PressableScale from '../PressableScale';
import { CapsulesTitle } from '../brand/Logo';
import { Plus, Qr } from './HomeIcons';

const TITLE_WIDTH = 152;

export default function HomeHeader({ onCreate, onScan, scanRef }: {
  onCreate: () => void;
  onScan: () => void;
  scanRef?: (node: any) => void;
}) {
  // Follows the text size setting, as far as the row has room for.
  const { fontScale } = useWindowDimensions();
  return (
    <View style={styles.header}>
      <CapsulesTitle width={TITLE_WIDTH * Math.min(1.2, Math.max(1, fontScale))} style={styles.title} />
      <View style={styles.actions}>
        <PressableScale
          scaleTo={0.85}
          style={styles.circle}
          onPress={onCreate}
          hitSlop={5}
          accessibilityRole="button"
          accessibilityLabel="Create"
          accessibilityHint="Opens a menu: new capsule, new group, scan QR code"
        >
          <Plus size={18} />
        </PressableScale>
        <PressableScale
          scaleTo={0.85}
          ref={scanRef}
          style={styles.circle}
          onPress={onScan}
          hitSlop={5}
          accessibilityRole="button"
          accessibilityLabel="Scan QR code to join a capsule"
        >
          <Qr size={18} />
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { height: 44, paddingLeft: 20, paddingRight: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // The p hangs low, so centring the box would leave the letters looking high.
  title: { transform: [{ translateY: 3 }] },
  actions: { flexDirection: 'row', gap: 10 },
  circle: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#1A1A1A', alignItems: 'center', justifyContent: 'center' },
});
