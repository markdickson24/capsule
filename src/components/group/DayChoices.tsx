import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import { useTheme } from '../../context/ThemeContext';
import { haptics } from '../../lib/haptics';
import { DAYS_IN_MONTH, MONTHS, WEEKDAYS, ScheduleDraft } from '../../lib/groupSchedule';
import type { RecurrenceAnchor } from '../../lib/recurrence';

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const { accentColor } = useTheme();
  return (
    <PressableScale
      style={[styles.chip, on && { backgroundColor: `${accentColor}29`, borderColor: accentColor }]}
      haptic={false}
      // Half the gap between chips: seven across is a touch under 44 wide.
      hitSlop={{ left: 4, right: 4 }}
      onPress={() => { haptics.selection(); onPress(); }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
    >
      <Text style={[styles.chipText, on && { color: accentColor }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{label}</Text>
    </PressableScale>
  );
}

function DayGrid({ days, value, onChange }: { days: number; value: number; onChange: (day: number) => void }) {
  const { accentColor, onAccentColor } = useTheme();
  return (
    <View style={styles.grid}>
      {Array.from({ length: Math.ceil(days / 7) }, (_, week) => (
        <View key={week} style={styles.week}>
          {Array.from({ length: 7 }, (_, i) => {
            const day = week * 7 + i + 1;
            if (day > days) return <View key={day} style={styles.cell} />;
            const on = day === value;
            return (
              <PressableScale
                key={day}
                style={styles.cell}
                haptic={false}
                onPress={() => { haptics.selection(); onChange(day); }}
                accessibilityRole="button"
                accessibilityLabel={`Day ${day}`}
                accessibilityState={{ selected: on }}
              >
                <View style={[styles.day, on && { backgroundColor: accentColor }]}>
                  <Text style={[styles.dayText, on && { color: onAccentColor, fontWeight: '700' }]} maxFontSizeMultiplier={1.2}>{day}</Text>
                </View>
              </PressableScale>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** The weekday, the day of the month or the date, by how often the group repeats. */
export default function DayChoices({ draft: { recurrence, anchor }, onChange }: {
  draft: ScheduleDraft;
  onChange: (anchor: RecurrenceAnchor) => void;
}) {
  if (recurrence === 'weekly') {
    return (
      <View style={styles.chips}>
        {WEEKDAYS.map((label, weekday) => (
          <Chip key={label} label={label} on={anchor.weekday === weekday} onPress={() => onChange({ ...anchor, weekday })} />
        ))}
      </View>
    );
  }
  if (recurrence === 'monthly') {
    const pick = (dayOfMonth: number) => onChange({ ...anchor, dayOfMonth });
    return (
      <>
        <View style={styles.chips}>
          {([['1st', 1], ['15th', 15], ['Last day', 31]] as const).map(([label, day]) => (
            <Chip key={label} label={label} on={anchor.dayOfMonth === day} onPress={() => pick(day)} />
          ))}
        </View>
        <DayGrid days={31} value={anchor.dayOfMonth!} onChange={pick} />
      </>
    );
  }
  const pickMonth = (month: number) => onChange({ ...anchor, month, day: Math.min(anchor.day!, DAYS_IN_MONTH[month - 1]) });
  return (
    <>
      {[0, 6].map(from => (
        <View key={from} style={styles.chips}>
          {MONTHS.slice(from, from + 6).map((label, i) => (
            <Chip key={label} label={label} on={anchor.month === from + i + 1} onPress={() => pickMonth(from + i + 1)} />
          ))}
        </View>
      ))}
      <DayGrid days={DAYS_IN_MONTH[anchor.month! - 1]} value={anchor.day!} onChange={day => onChange({ ...anchor, day })} />
    </>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: 8 },
  chip: {
    flex: 1, height: 44, borderRadius: 22, backgroundColor: '#242424',
    borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center',
  },
  chipText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  grid: { gap: 2 },
  week: { flexDirection: 'row' },
  cell: { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center' },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontSize: 15, fontWeight: '500', color: '#FFFFFF' },
});
