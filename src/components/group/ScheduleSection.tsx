import React from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { ChevronRight } from '../capsule/CapsuleIcons';
import PressableScale from '../PressableScale';
import RepeatTabs from './RepeatTabs';
import NextSteps from './NextSteps';
import { useTheme } from '../../context/ThemeContext';
import {
  dayValue, reminderLabel, scheduleChanged, scheduleSentence, timeLabel, FormMode, ScheduleDraft,
} from '../../lib/groupSchedule';
import type { RecurrenceInterval } from '../../lib/recurrence';

export type ScheduleField = 'day' | 'time' | 'reminder';

/** Repeat tabs, the sentence they make, the settings and what follows from them. */
export default function ScheduleSection({ draft, saved, people, now, mode, paused = false, collecting = null, pauseRow, onRecurrence, onEdit }: {
  draft: ScheduleDraft;
  /** Manage only: values that differ from it show in accent. */
  saved?: ScheduleDraft;
  people: number;
  now: number;
  mode: FormMode;
  paused?: boolean;
  /** Manage only: when the capsule collecting now opens. */
  collecting?: number | null;
  pauseRow?: { busy: boolean; onToggle: () => void };
  onRecurrence: (value: RecurrenceInterval) => void;
  onEdit: (field: ScheduleField) => void;
}) {
  const { accentColor } = useTheme();
  const repeats = draft.recurrence !== 'manual';

  const rows: { field: ScheduleField; label: string; value: string; changed: boolean }[] = repeats ? [
    {
      field: 'day', label: 'Opens on', value: dayValue(draft),
      changed: !!saved && (saved.recurrence !== draft.recurrence || dayValue(saved) !== dayValue(draft)),
    },
    {
      field: 'time', label: 'Time', value: timeLabel(draft.anchor.hour, draft.anchor.minute),
      changed: !!saved && (saved.anchor.hour !== draft.anchor.hour || saved.anchor.minute !== draft.anchor.minute),
    },
    {
      field: 'reminder', label: 'Reminder',
      value: draft.reminderLeadHours === null ? 'Off' : `${reminderLabel(draft.reminderLeadHours)} before`,
      changed: !!saved && saved.reminderLeadHours !== draft.reminderLeadHours,
    },
  ] : [];

  return (
    <View style={styles.section}>
      <RepeatTabs value={draft.recurrence} onChange={onRecurrence} />
      <Text style={styles.sentence} maxFontSizeMultiplier={1.2}>
        {scheduleSentence(draft).map((part, i) => (
          <Text key={i} style={part.accent && { color: accentColor }} maxFontSizeMultiplier={1.2}>{part.text}</Text>
        ))}
      </Text>
      {repeats && (
        <View style={styles.card}>
          {rows.map((row, i) => (
            <PressableScale
              key={row.field}
              style={[styles.row, i > 0 && styles.divided]}
              scaleTo={0.98}
              onPress={() => onEdit(row.field)}
              accessibilityRole="button"
              accessibilityLabel={`${row.label}, ${row.value}`}
            >
              <Text style={styles.label} maxFontSizeMultiplier={1.3}>{row.label}</Text>
              <Text style={[styles.value, row.changed && { color: accentColor }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
                {row.value}
              </Text>
              <ChevronRight size={18} color="#888888" />
            </PressableScale>
          ))}
          {pauseRow && (
            <View style={[styles.row, styles.pauseRow, styles.divided]}>
              <Text style={styles.label} maxFontSizeMultiplier={1.3}>Schedule is {paused ? 'paused' : 'running'}</Text>
              <Switch
                style={styles.switch}
                value={!paused}
                onValueChange={pauseRow.onToggle}
                disabled={pauseRow.busy}
                trackColor={{ true: accentColor, false: '#3A3A3A' }}
                ios_backgroundColor="#3A3A3A"
                thumbColor="#FFFFFF"
                accessibilityLabel="Run the schedule"
              />
            </View>
          )}
        </View>
      )}
      <NextSteps
        draft={draft}
        people={people}
        now={now}
        mode={mode}
        paused={paused && repeats}
        collecting={collecting}
        changed={!!saved && scheduleChanged(saved, draft)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 14 },
  sentence: { fontSize: 24, fontWeight: '800', lineHeight: 31, letterSpacing: -0.5, color: '#FFFFFF' },
  card: { backgroundColor: '#1A1A1A', borderRadius: 18, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48 },
  divided: { borderTopWidth: 1, borderTopColor: '#2A2A2A' },
  pauseRow: { height: 56, justifyContent: 'space-between' },
  switch: { alignSelf: 'center' }, // iOS switches pin themselves to the top
  label: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  value: { flex: 1, textAlign: 'right', fontSize: 15, fontWeight: '500', color: '#888888' },
});
