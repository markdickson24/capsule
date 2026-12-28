import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { dayKey } from '../../lib/calendarRange';
import { haptics } from '../../lib/haptics';
import { reduceMotion, springTo } from '../../lib/motion';
import { TEXT_GREY } from '../../lib/uiTokens';
import PressableScale from '../PressableScale';
import { ChevronLeft, ChevronRight } from '../capsule/CapsuleIcons';

/** Months since year 0: one number that orders and steps across years. */
export const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth();

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** Always six rows, so nothing below jumps between months. */
export default function MonthGrid({ month, onMonthChange, selected, onSelect, minDate, marked, markedLabel }: {
  month: number;
  onMonthChange: (month: number) => void;
  selected: Date | null;
  /** Local midnight of the tapped day. */
  onSelect: (day: Date) => void;
  /** Earlier days are disabled. */
  minDate?: Date;
  /** Gets a dot (the event day). */
  marked?: Date;
  markedLabel?: string;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const year = Math.floor(month / 12);
  const m = month - year * 12;
  const lead = new Date(year, m, 1).getDay();
  const count = new Date(year, m + 1, 0).getDate();
  const title = new Date(year, m, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const canBack = !minDate || month > monthIndex(minDate);

  const today = dayKey(new Date());
  const min = minDate ? dayKey(minDate) : 0;
  const chosen = selected ? dayKey(selected) : 0;
  const dot = marked ? dayKey(marked) : 0;

  // Created during render, so the new month never shows in place for a frame.
  const shown = useRef(month);
  const { from, t } = useMemo(() => {
    const dir = reduceMotion() ? 0 : Math.sign(month - shown.current);
    return { from: dir, t: new Animated.Value(dir ? 0 : 1) };
  }, [month]);
  useEffect(() => {
    shown.current = month;
    if (from) springTo(t, 1, 'morph');
  }, [t]);

  const step = (by: number) => { haptics.selection(); onMonthChange(month + by); };

  return (
    <View style={styles.month}>
      <View style={styles.header}>
        <Text style={styles.title} maxFontSizeMultiplier={1.3} accessibilityRole="header">{title}</Text>
        <View style={styles.arrows}>
          <PressableScale
            style={styles.arrow} haptic={false} scaleTo={0.85} disabled={!canBack} onPress={() => step(-1)}
            accessibilityRole="button" accessibilityLabel="Previous month" accessibilityState={{ disabled: !canBack }}
          >
            <ChevronLeft size={18} strokeWidth={2} color={canBack ? accentColor : '#555555'} />
          </PressableScale>
          <PressableScale
            style={styles.arrow} haptic={false} scaleTo={0.85} onPress={() => step(1)}
            accessibilityRole="button" accessibilityLabel="Next month"
          >
            <ChevronRight size={18} strokeWidth={2} color={accentColor} />
          </PressableScale>
        </View>
      </View>

      <View style={styles.week}>
        {WEEKDAYS.map((d, i) => (
          <Text key={i} style={styles.weekday} maxFontSizeMultiplier={1.3}>{d}</Text>
        ))}
      </View>

      <Animated.View
        style={[styles.days, {
          opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
          transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [from * 28, 0] }) }],
        }]}
      >
        {[0, 1, 2, 3, 4, 5].map(row => (
          <View key={row} style={styles.week}>
            {[0, 1, 2, 3, 4, 5, 6].map(col => {
              const day = row * 7 + col - lead + 1;
              if (day < 1 || day > count) return <View key={col} style={styles.cell} />;
              const date = new Date(year, m, day);
              const key = dayKey(date);
              const past = key < min;
              const on = key === chosen;
              const isToday = key === today;
              const isMarked = key === dot;
              return (
                <PressableScale
                  key={col}
                  style={styles.cell}
                  scaleTo={0.85}
                  haptic={false}
                  disabled={past}
                  hitSlop={{ top: 1, bottom: 1 }}
                  onPress={() => { haptics.selection(); onSelect(date); }}
                  accessibilityRole="button"
                  accessibilityLabel={date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
                    + (isMarked && markedLabel ? `, ${markedLabel}` : '')}
                  accessibilityState={{ selected: on, disabled: past }}
                >
                  <View style={[styles.circle, isToday && !on && styles.today]}>
                    {on && <Selection key={key} color={accentColor} />}
                    <Text
                      style={[styles.day, (isToday || on) && styles.dayBold, past && styles.past, on && { color: onAccentColor }]}
                      maxFontSizeMultiplier={1.3}
                    >
                      {day}
                    </Text>
                    {isMarked && <View style={[styles.dot, { backgroundColor: on ? onAccentColor : accentColor }]} />}
                  </View>
                </PressableScale>
              );
            })}
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

function Selection({ color }: { color: string }) {
  const t = useRef(new Animated.Value(reduceMotion() ? 1 : 0)).current;
  useEffect(() => { springTo(t, 1, 'bounce'); }, [t]);
  return (
    <Animated.View
      style={[styles.selection, {
        backgroundColor: color,
        transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
      }]}
    />
  );
}

const styles = StyleSheet.create({
  month: { gap: 4 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  // The margins give the 44pt targets back to the sheet's height budget.
  arrows: { flexDirection: 'row', gap: 4, marginVertical: -10, marginRight: -13 },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  days: { gap: 2 },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, height: 18, textAlign: 'center', fontSize: 12, fontWeight: '700', color: '#888888' },
  cell: { flex: 1, height: 36, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  selection: { ...StyleSheet.absoluteFillObject, borderRadius: 18 },
  today: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.5)' },
  day: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  dayBold: { fontWeight: '700' },
  past: { color: TEXT_GREY },
  // Out of the flow, so the number stays centred with the others.
  dot: { position: 'absolute', bottom: 4, width: 5, height: 5, borderRadius: 2.5 },
});
