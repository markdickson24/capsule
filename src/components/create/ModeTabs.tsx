import React, { useEffect, useRef, useState } from 'react';
import { Animated, LayoutRectangle, Pressable, StyleSheet, Text, View } from 'react-native';
import { haptics } from '../../lib/haptics';
import { springTo } from '../../lib/motion';
import type { UnlockMode } from '../../types/database';

const MODES: { mode: UnlockMode; label: string }[] = [
  { mode: 'time', label: 'On a date' },
  { mode: 'proximity', label: 'Together' },
  { mode: 'both', label: 'Both' },
];

const LARGE_LABEL: Partial<Record<UnlockMode, string>> = { proximity: 'When together' };

/** `large` fills its row in three equal parts. */
export default function ModeTabs({ value, onChange, size }: {
  value: UnlockMode;
  onChange: (mode: UnlockMode) => void;
  size: 'small' | 'large';
}) {
  const index = Math.max(0, MODES.findIndex(m => m.mode === value));
  const at = useRef(new Animated.Value(index)).current;
  const [rects, setRects] = useState<(LayoutRectangle | undefined)[]>([]);
  useEffect(() => { springTo(at, index, 'morph'); }, [at, index]);

  const measured = MODES.every((_, i) => rects[i]);
  const large = size === 'large';

  // The options differ in width and only transforms run natively, so the pill
  // is two round ends and a 1pt middle stretched between them.
  let pill: React.ReactNode = null;
  if (measured && large) {
    // Equal thirds, so one view with Figma's corners only has to move.
    const all = rects as LayoutRectangle[];
    pill = (
      <Animated.View
        pointerEvents="none"
        style={[styles.pill, styles.pillLarge, {
          top: all[0].y, width: all[0].width, height: all[0].height,
          transform: [{ translateX: at.interpolate({ inputRange: [0, 1, 2], outputRange: all.map(r => r.x) }) }],
        }]}
      />
    );
  } else if (measured) {
    const all = rects as LayoutRectangle[];
    const h = all[0].height;
    const along = (f: (r: LayoutRectangle) => number) =>
      at.interpolate({ inputRange: [0, 1, 2], outputRange: all.map(f) });
    const end = [styles.pill, { width: h, height: h, borderRadius: h / 2 }];
    pill = (
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Animated.View style={[end, { top: all[0].y, transform: [{ translateX: along(r => r.x) }] }]} />
        <Animated.View style={[end, { top: all[0].y, transform: [{ translateX: along(r => r.x + r.width - h) }] }]} />
        <Animated.View
          style={[styles.pill, {
            top: all[0].y, width: 1, height: h,
            transform: [
              { translateX: along(r => r.x + r.width / 2 - 0.5) },
              { scaleX: along(r => Math.max(0, r.width - h) + 1) },
            ],
          }]}
        />
      </View>
    );
  }

  return (
    <View style={[styles.track, large && styles.trackLarge]} accessibilityRole="tablist">
      {pill}
      {MODES.map((m, i) => {
        const on = i === index;
        return (
          <Pressable
            key={m.mode}
            style={[styles.option, large && styles.optionLarge, on && !measured && styles.unmeasured]}
            hitSlop={{ top: 5, bottom: 5 }}
            onLayout={e => {
              const r = e.nativeEvent.layout;
              setRects(prev => { const next = prev.slice(); next[i] = r; return next; });
            }}
            onPress={() => { if (!on) { haptics.selection(); onChange(m.mode); } }}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
          >
            <Text
              style={[styles.label, on && styles.labelOn]}
              numberOfLines={1}
              adjustsFontSizeToFit={large}
              minimumFontScale={0.85}
              maxFontSizeMultiplier={1.3}
            >
              {(large && LARGE_LABEL[m.mode]) || m.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', gap: 2, padding: 3, borderRadius: 999, backgroundColor: '#0A0A0A' },
  trackLarge: { alignSelf: 'stretch', borderRadius: 12 },
  pill: { position: 'absolute', left: 0, backgroundColor: '#3A3A3A' },
  option: { paddingHorizontal: 11, paddingVertical: 9, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  optionLarge: { flex: 1, paddingHorizontal: 2, paddingVertical: 11, borderRadius: 9 },
  pillLarge: { borderRadius: 9 },
  unmeasured: { backgroundColor: '#3A3A3A' },
  label: { fontSize: 13, fontWeight: '700', color: '#888888' },
  labelOn: { color: '#FFFFFF' },
});
