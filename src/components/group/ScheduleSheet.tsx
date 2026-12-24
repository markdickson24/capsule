import React, { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Sheet from '../capsule/Sheet';
import PressableScale from '../PressableScale';
import DayChoices, { Chip } from './DayChoices';
import TimeRow from '../create/TimeRow';
import {
  daySummary, reminderLabel, reminderSummary, scheduleChanged,
  REMINDER_OPTIONS, FormMode, ScheduleDraft,
} from '../../lib/groupSchedule';
import type { ScheduleField } from './ScheduleSection';

/** One setting of the schedule, edited on a copy: Done applies it, closing drops it. */
export default function ScheduleSheet({ field, draft, saved, mode, now, collecting = null, onApply, onClose }: {
  field: ScheduleField | null;
  draft: ScheduleDraft;
  /** Manage only: what the group has now. */
  saved?: ScheduleDraft;
  mode: FormMode;
  now: number;
  collecting?: number | null;
  onApply: (draft: ScheduleDraft) => void;
  onClose: () => void;
}) {
  const [copy, setCopy] = useState(draft);
  const [shown, setShown] = useState<ScheduleField>('day'); // kept while the sheet leaves
  // Android's picker is a dialog, so it waits for a tap.
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState(false);

  if (open !== (field !== null)) {
    setOpen(field !== null);
    if (field) {
      setShown(field);
      setCopy(draft);
      setPicking(Platform.OS !== 'android');
    }
  }

  // An Off copy (before the first opening) has no schedule to describe.
  const summary = copy.recurrence === 'manual' ? null
    : shown === 'reminder' ? reminderSummary(copy, now, mode === 'manage' ? collecting : null)
    : daySummary(copy, now, mode, collecting, !!saved && scheduleChanged(saved, copy));
  const title = shown === 'time' ? 'What time?'
    : shown === 'reminder' ? 'Remind everyone?'
    : draft.recurrence === 'yearly' ? 'Which date?' : 'Which day?';
  // Only the wall clock matters; a winter date has no hour that a clock change skips.
  const time = new Date(2027, 0, 1, copy.anchor.hour, copy.anchor.minute);

  function done() {
    onApply(copy);
    onClose();
  }

  return (
    <Sheet visible={field !== null} onClose={onClose} title={title}>
      {summary && (
        <>
          {shown === 'day' && <DayChoices draft={copy} onChange={anchor => setCopy({ ...copy, anchor })} />}
          {shown === 'time' && (
            <TimeRow
              value={time}
              open={picking}
              minuteInterval={15}
              onToggle={() => setPicking(p => !p)}
              onChange={(hour, minute) => setCopy(c => ({ ...c, anchor: { ...c.anchor, hour, minute } }))}
            />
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
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: 8 },
  summary: { borderRadius: 14, backgroundColor: '#242424', padding: 12, gap: 2 },
  summaryTitle: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  summarySub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  done: { height: 52, borderRadius: 26, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  doneText: { fontSize: 17, fontWeight: '700', color: '#0A0A0A' },
});
