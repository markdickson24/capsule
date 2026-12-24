import React, { useState } from 'react';
import { Keyboard, StyleSheet, Text, TextInput, View } from 'react-native';
import Sheet from '../capsule/Sheet';
import PressableScale from '../PressableScale';
import DayChoices, { Chip } from './DayChoices';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import {
  atLocalNoon, clampDays, daySummary, dayValue, lockLabel, lockSummary, reminderLabel, reminderSummary,
  DAY_PRESETS, REMINDER_OPTIONS, FormMode, ScheduleDraft,
} from '../../lib/groupSchedule';
import type { ScheduleField } from './ScheduleSection';

/** One setting of the schedule, edited on a copy: Done applies it, closing drops it. */
export default function ScheduleSheet({ field, draft, mode, now, onApply, onClose }: {
  field: ScheduleField | null;
  draft: ScheduleDraft;
  mode: FormMode;
  now: number;
  onApply: (draft: ScheduleDraft) => void;
  onClose: () => void;
}) {
  const [copy, setCopy] = useState(draft);
  const [shown, setShown] = useState<ScheduleField>('day'); // kept while the sheet leaves
  const [custom, setCustom] = useState(false);
  const [days, setDays] = useState('');
  const [open, setOpen] = useState(false);
  const keyboard = useKeyboardHeight();

  if (open !== (field !== null)) {
    setOpen(field !== null);
    if (field) {
      setShown(field);
      setCopy(draft);
      setCustom(!DAY_PRESETS.includes(draft.unlockDays));
      setDays(String(draft.unlockDays));
    }
  }

  const newDay = shown === 'day' && copy.recurrence !== 'manual' && dayValue(copy) !== dayValue(draft);
  const edited = custom ? { ...copy, unlockDays: clampDays(days, copy.unlockDays) }
    : newDay ? { ...copy, anchor: atLocalNoon(copy.anchor, new Date(now)) }
    : copy;
  // An Off copy (before the first opening) has no start to describe.
  const summary = edited.recurrence === 'manual' ? null
    : shown === 'day' ? daySummary(edited, now, mode)
    : shown === 'lock' ? lockSummary(edited, now, mode)
    : reminderSummary(edited, now);
  const title = shown === 'lock' ? 'How long is it locked?'
    : shown === 'reminder' ? 'Remind everyone?'
    : draft.recurrence === 'yearly' ? 'Which date?' : 'Which day?';

  function done() {
    Keyboard.dismiss();
    onApply(edited);
    onClose();
  }

  return (
    <Sheet visible={field !== null} onClose={() => { Keyboard.dismiss(); onClose(); }} title={title}>
      {summary && (
        <>
          {shown === 'day' && <DayChoices draft={copy} onChange={anchor => setCopy({ ...copy, anchor })} />}
          {shown === 'lock' && (
            <>
              <View style={styles.chips}>
                {DAY_PRESETS.map(preset => (
                  <Chip
                    key={preset}
                    label={lockLabel(preset)}
                    on={!custom && copy.unlockDays === preset}
                    onPress={() => { Keyboard.dismiss(); setCustom(false); setCopy({ ...copy, unlockDays: preset }); }}
                  />
                ))}
                <Chip
                  label="Custom"
                  on={custom}
                  onPress={() => { setCustom(true); setDays(String(edited.unlockDays)); setCopy(edited); }}
                />
              </View>
              {custom && (
                <View style={styles.daysRow}>
                  <Text style={styles.daysLabel} maxFontSizeMultiplier={1.3}>Days</Text>
                  <TextInput
                    style={styles.daysInput}
                    value={days}
                    onChangeText={text => setDays(text.replace(/[^0-9]/g, '').slice(0, 3))}
                    keyboardType="number-pad"
                    maxLength={3}
                    maxFontSizeMultiplier={1.3}
                    accessibilityLabel="Days"
                  />
                </View>
              )}
            </>
          )}
          {shown === 'reminder' && (
            <View style={styles.chips}>
              {REMINDER_OPTIONS.map(hours => (
                <Chip
                  key={String(hours)}
                  label={reminderLabel(hours)}
                  on={copy.reminderLeadHours === hours}
                  onPress={() => setCopy({ ...copy, reminderLeadHours: hours })}
                />
              ))}
            </View>
          )}
          <View style={styles.summary}>
            <Text style={styles.summaryTitle} maxFontSizeMultiplier={1.3}>{summary.title}</Text>
            <Text style={styles.summarySub} maxFontSizeMultiplier={1.3}>{summary.sub}</Text>
          </View>
        </>
      )}
      <PressableScale style={styles.done} onPress={done} accessibilityRole="button" accessibilityLabel="Done">
        <Text style={styles.doneText} maxFontSizeMultiplier={1.3}>Done</Text>
      </PressableScale>
      {keyboard > 0 && <View style={{ height: Math.max(0, keyboard - 32) }} />}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: 8 },
  daysRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    height: 52, borderRadius: 16, backgroundColor: '#242424', paddingHorizontal: 16,
  },
  daysLabel: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  daysInput: { minWidth: 80, height: 52, textAlign: 'right', fontSize: 16, fontWeight: '500', color: '#FFFFFF' },
  summary: { borderRadius: 14, backgroundColor: '#242424', padding: 12, gap: 2 },
  summaryTitle: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  summarySub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  done: { height: 52, borderRadius: 26, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  doneText: { fontSize: 17, fontWeight: '700', color: '#0A0A0A' },
});
