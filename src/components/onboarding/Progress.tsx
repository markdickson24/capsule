import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function Progress({ step }: { step: number }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.row, { top: insets.top + 19 }]}
      pointerEvents="none"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${step} of 4`}
    >
      {[1, 2, 3, 4].map(n => <View key={n} style={[styles.bar, n <= step && styles.done]} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', gap: 6 },
  bar: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' },
  done: { backgroundColor: '#FFFFFF' },
});
