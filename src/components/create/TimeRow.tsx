import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useTheme } from '../../context/ThemeContext';
import PressableScale from '../PressableScale';
import RollingText from '../RollingText';
import { Clock } from './CreateIcons';

/** A label with its value in a chip: the date sheet's Time and event day rows. */
export function ValueRow({ icon, label, value, open, onPress, compact = false }: {
  icon: React.ReactNode;
  label: string;
  value: string;
  open: boolean;
  onPress: () => void;
  compact?: boolean;
}) {
  const { accentColor } = useTheme();
  return (
    <PressableScale
      style={[styles.row, compact && styles.rowCompact]}
      scaleTo={0.98}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${value}`}
      accessibilityState={{ expanded: open }}
    >
      <View style={styles.label}>
        {icon}
        <Text style={[styles.labelText, compact && styles.compactText]} numberOfLines={1} maxFontSizeMultiplier={1.3}>{label}</Text>
      </View>
      <View style={[styles.chip, compact && styles.chipCompact]}>
        <RollingText
          text={value}
          distance={12}
          align="right"
          style={[styles.value, compact && styles.compactText, open && { color: accentColor }]}
          maxFontSizeMultiplier={1.3}
        />
      </View>
    </PressableScale>
  );
}

/**
 * The picker sits inline: the sheet is already a Modal and iOS can't stack a
 * second one. Android's picker is a native dialog; the web has no
 * DateTimePicker at all, so it gets the browser's time input.
 */
export default function TimeRow({ value, open, onToggle, onChange, minuteInterval }: {
  value: Date;
  minuteInterval?: 15;
  open: boolean;
  onToggle: () => void;
  onChange: (hours: number, minutes: number) => void;
}) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <View style={styles.card}>
      <ValueRow
        icon={<Clock size={18} strokeWidth={2} color="#FFFFFF" />}
        label="Time"
        value={value.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
        open={open}
        onPress={onToggle}
      />
      {open && (Platform.OS === 'web' ? (
        <View style={styles.web}>
          {React.createElement('input', {
            type: 'time',
            value: `${pad(value.getHours())}:${pad(value.getMinutes())}`,
            'aria-label': 'Time',
            autoFocus: true,
            onChange: (e: { target: { value: string } }) => {
              const [h, m] = e.target.value.split(':').map(Number);
              if (Number.isFinite(h) && Number.isFinite(m)) onChange(h, m);
            },
            style: WEB_INPUT,
          })}
        </View>
      ) : (
        <DateTimePicker
          value={value}
          mode="time"
          minuteInterval={minuteInterval}
          style={styles.wheel}
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          themeVariant="dark"
          onChange={(event, date) => {
            if (Platform.OS !== 'ios') onToggle(); // the dialog is gone either way
            if (event.type !== 'dismissed' && date) onChange(date.getHours(), date.getMinutes());
          }}
        />
      ))}
    </View>
  );
}

const WEB_INPUT = {
  width: '100%', boxSizing: 'border-box', background: '#3A3A3A', color: '#FFFFFF', border: 'none',
  borderRadius: 10, padding: '10px 12px', fontSize: 16, colorScheme: 'dark',
};

const styles = StyleSheet.create({
  card: { backgroundColor: '#242424', borderRadius: 14, overflow: 'hidden' },
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    paddingLeft: 14, paddingRight: 8, paddingVertical: 8, minHeight: 52,
  },
  rowCompact: { paddingVertical: 6, minHeight: 44 },
  label: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  labelText: { flexShrink: 1, fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  chip: { backgroundColor: '#3A3A3A', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  chipCompact: { paddingVertical: 6, paddingHorizontal: 10 },
  value: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  compactText: { fontSize: 15 },
  wheel: { alignSelf: 'center' },
  web: { paddingHorizontal: 8, paddingBottom: 8 },
});
