import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import { springTo } from '../../lib/motion';
import { ChevronLeft, Close } from '../capsule/CapsuleIcons';

export default function CreateTopBar({ step, steps, leading, onLeading, trailing }: {
  /** 1-based. */
  step: number;
  steps: number;
  leading: 'close' | 'back';
  onLeading: () => void;
  /** Replaces 'n of m'. */
  trailing?: { label: string; onPress: () => void };
}) {
  const Icon = leading === 'close' ? Close : ChevronLeft;
  return (
    <View style={styles.bar}>
      <View style={styles.center} pointerEvents="none">
        <View style={styles.progress} accessible accessibilityLabel={`Step ${step} of ${steps}`}>
          {Array.from({ length: steps }, (_, i) => <Segment key={i} filled={i < step} />)}
        </View>
      </View>
      <PressableScale
        style={styles.leading}
        scaleTo={0.9}
        onPress={onLeading}
        accessibilityRole="button"
        accessibilityLabel={leading === 'close' ? 'Close' : 'Back'}
      >
        <Icon size={leading === 'close' ? 18 : 20} color="#FFFFFF" strokeWidth={2} />
      </PressableScale>
      {trailing ? (
        <PressableScale style={styles.trailing} onPress={trailing.onPress} hitSlop={8} accessibilityRole="button">
          <Text style={styles.action} maxFontSizeMultiplier={1.3}>{trailing.label}</Text>
        </PressableScale>
      ) : (
        <View style={styles.trailing}>
          <Text style={styles.count} maxFontSizeMultiplier={1.3}>{step} of {steps}</Text>
        </View>
      )}
    </View>
  );
}

function Segment({ filled }: { filled: boolean }) {
  const t = useRef(new Animated.Value(filled ? 1 : 0)).current;
  useEffect(() => { springTo(t, filled ? 1 : 0, 'morph'); }, [t, filled]);
  return (
    <View style={styles.segment}>
      <Animated.View style={[styles.fill, { transform: [{ scaleX: t }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: 44, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  progress: { width: 120, height: 4, flexDirection: 'row', gap: 6 },
  segment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: '#3A3A3A', overflow: 'hidden' },
  fill: { flex: 1, backgroundColor: '#FFFFFF', transformOrigin: 'left' },
  leading: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#1A1A1A', alignItems: 'center', justifyContent: 'center' },
  trailing: { minWidth: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  count: { fontSize: 13, fontWeight: '600', color: '#888888' },
  action: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
});
