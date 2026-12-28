import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { haptics } from '../../lib/haptics';
import { springTo } from '../../lib/motion';
import type { RecurrenceInterval } from '../../lib/recurrence';

const OPTIONS: { value: RecurrenceInterval; label: string }[] = [
  { value: 'manual', label: 'Off' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];

export default function RepeatTabs({ value, onChange }: {
  value: RecurrenceInterval;
  onChange: (value: RecurrenceInterval) => void;
}) {
  const index = OPTIONS.findIndex(o => o.value === value);
  const at = useRef(new Animated.Value(index)).current;
  const [width, setWidth] = useState(0);
  useEffect(() => { springTo(at, index, 'morph'); }, [at, index]);
  const part = Math.max(0, width - 6) / OPTIONS.length;

  return (
    <View style={styles.track} onLayout={e => setWidth(e.nativeEvent.layout.width)} accessibilityRole="tablist">
      {part > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[styles.pill, { width: part, transform: [{ translateX: Animated.multiply(at, part) }] }]}
        />
      )}
      {OPTIONS.map(o => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            style={styles.option}
            hitSlop={{ top: 3, bottom: 3 }}
            onPress={() => { if (!on) { haptics.selection(); onChange(o.value); } }}
            accessibilityRole="tab"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
          >
            <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1} maxFontSizeMultiplier={1.3}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', height: 44, borderRadius: 22, padding: 3, backgroundColor: '#1A1A1A' },
  pill: { position: 'absolute', left: 3, top: 3, height: 38, borderRadius: 19, backgroundColor: '#2A2A2A' },
  option: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 13, fontWeight: '600', color: '#888888' },
  labelOn: { fontWeight: '700', color: '#FFFFFF' },
});
