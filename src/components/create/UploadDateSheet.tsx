import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Sheet from '../capsule/Sheet';
import CreateButton from './CreateButton';
import { Calendar, Sun } from './CreateIcons';
import { SuggestionTile } from './DateSheet';
import MonthGrid, { monthIndex } from './MonthGrid';
import TimeRow from './TimeRow';
import { UploadDate, uploadDateProblem, uploadSuggestions } from '../../lib/createFlow';
import { dayAndTimeText, dayText } from '../../lib/dateText';
import { haptics } from '../../lib/haptics';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import type { CreateDraft } from './types';

const WORDS = {
  start: {
    title: 'When do uploads open?', line: 'No one can add photos or videos before this.',
    none: 'Right away', verb: 'open',
  },
  close: {
    title: 'When do uploads close?', line: 'No one can add photos or videos after this.',
    none: 'When it opens', verb: 'close',
  },
};

const minute = (d: Date) => Math.floor(d.getTime() / 60_000);
const startFrom = (value: Date | null) => ({ value, month: monthIndex(value ?? new Date()), timeOpen: false });

/** When uploads open or close. Edits a copy: the white button commits it, closing drops it. */
export default function UploadDateSheet({ visible, onClose, onClosed, kind, draft, onDone }: {
  visible: boolean;
  onClose: () => void;
  onClosed?: () => void;
  kind: UploadDate;
  draft: CreateDraft;
  onDone: (date: Date | null) => void;
}) {
  const current = kind === 'start' ? draft.startAt : draft.closeAt;
  const [state, setState] = useState(() => startFrom(current));
  const [wasVisible, setWasVisible] = useState(visible);
  const [, recheck] = useState(0);
  const scroll = useRef<ScrollView>(null);
  // Reset during render, so a reopened sheet never shows the last edit.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setState(startFrom(current));
  }

  const { value, month, timeOpen } = state;
  const now = new Date();
  const words = WORDS[kind];
  const problem = uploadDateProblem(kind, value, draft, now);
  const suggestions = uploadSuggestions(kind, draft, now);

  const choose = (date: Date | null) => setState(s => ({
    value: date, month: date ? monthIndex(date) : s.month, timeOpen: date ? s.timeOpen : false,
  }));
  const setClock = (day: Date, hours: number, minutes: number) => {
    const next = new Date(day);
    next.setHours(hours, minutes, 0, 0);
    choose(next);
  };

  const done = () => {
    // The chosen time may have passed while the sheet sat open.
    if (uploadDateProblem(kind, value, draft, new Date())) {
      haptics.warning();
      recheck(n => n + 1);
      return;
    }
    onDone(value);
  };

  const label = value
    ? `Uploads ${words.verb} ${dayAndTimeText(value, now)}`
    : kind === 'start' ? 'Uploads open right away' : 'Uploads close when it opens';

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={onClosed} title={words.title}>
      <View style={styles.content}>
        <ScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
          alwaysBounceVertical={false}
          onContentSizeChange={() => { if (timeOpen) scroll.current?.scrollToEnd(); }}
        >
          <Text style={styles.line} maxFontSizeMultiplier={MAX_FONT_SCALE}>{words.line}</Text>
          <View style={styles.row}>
            <SuggestionTile label={words.none} selected={!value} onPress={() => choose(null)} />
          </View>
          {[0, 2].filter(i => i < suggestions.length).map(i => (
            <View key={i} style={styles.row}>
              {suggestions.slice(i, i + 2).map(s => (
                <SuggestionTile
                  key={s.label}
                  Icon={s.label === 'Tomorrow' ? Sun : Calendar}
                  label={s.label}
                  sub={dayText(s.date, now)}
                  selected={!!value && minute(s.date) === minute(value)}
                  onPress={() => choose(s.date)}
                />
              ))}
              {i + 1 === suggestions.length && <View style={styles.spacer} />}
            </View>
          ))}
          <MonthGrid
            month={month}
            onMonthChange={m => setState(s => ({ ...s, month: m }))}
            selected={value}
            onSelect={day => setClock(day, value?.getHours() ?? 12, value?.getMinutes() ?? 0)}
            minDate={new Date(now.getFullYear(), now.getMonth(), now.getDate())}
          />
          {value && (
            <TimeRow
              value={value}
              open={timeOpen}
              onToggle={() => setState(s => ({ ...s, timeOpen: !s.timeOpen }))}
              onChange={(hours, minutes) => setClock(value, hours, minutes)}
            />
          )}
        </ScrollView>

        {problem && (
          <Text style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityLiveRegion="polite">
            {problem}
          </Text>
        )}
        <CreateButton label={label} onPress={done} disabled={!!problem} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { flexShrink: 1, gap: 12 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 9 },
  line: { fontSize: 13, fontWeight: '500', color: '#888888' },
  row: { flexDirection: 'row', gap: 8 },
  spacer: { flex: 1 },
  error: { fontSize: 13, fontWeight: '600', color: '#FF3B30', textAlign: 'center' },
});
