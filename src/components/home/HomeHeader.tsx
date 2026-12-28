import React from 'react';
import { View, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import PressableScale from '../PressableScale';
import ScriptTitle from '../brand/ScriptTitle';
import { Plus, Qr } from './HomeIcons';

export default function HomeHeader({ onCreate, onScan, scanRef }: {
  onCreate: () => void;
  onScan: () => void;
  scanRef?: (node: any) => void;
}) {
  return (
    <View style={styles.header}>
      {/* Cards fade out under the title as they scroll up. */}
      <LinearGradient
        colors={['#0A0A0A', '#0A0A0A', 'rgba(10,10,10,0)']}
        locations={[0, 0.25, 1]}
        style={styles.fade}
        pointerEvents="none"
      />
      <ScriptTitle text="Capsules" />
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
  header: { height: 44, paddingLeft: 20, paddingRight: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', zIndex: 1, marginBottom: 4 },
  fade: { position: 'absolute', left: 0, right: 0, top: 44, height: 16 },
  actions: { flexDirection: 'row', gap: 10 },
  circle: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#1A1A1A', alignItems: 'center', justifyContent: 'center' },
});
