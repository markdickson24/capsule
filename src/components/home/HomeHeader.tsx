import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Plus, Qr } from './HomeIcons';

export default function HomeHeader({ onCreate, onScan, scanRef }: {
  onCreate: () => void;
  onScan: () => void;
  scanRef?: (node: any) => void;
}) {
  return (
    <View style={styles.header}>
      <Text style={styles.title} accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.2}>Capsules</Text>
      <View style={styles.actions}>
        <TouchableOpacity
          style={styles.circle}
          onPress={onCreate}
          hitSlop={5}
          accessibilityRole="button"
          accessibilityLabel="Create a capsule"
        >
          <Plus size={18} />
        </TouchableOpacity>
        <TouchableOpacity
          ref={scanRef}
          style={styles.circle}
          onPress={onScan}
          hitSlop={5}
          accessibilityRole="button"
          accessibilityLabel="Scan QR code to join a capsule"
        >
          <Qr size={18} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { height: 44, paddingLeft: 20, paddingRight: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 30, fontWeight: '900', letterSpacing: -0.9, color: '#FFFFFF', flexShrink: 1 },
  actions: { flexDirection: 'row', gap: 10 },
  circle: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#1A1A1A', alignItems: 'center', justifyContent: 'center' },
});
