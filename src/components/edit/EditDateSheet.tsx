import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import Sheet from '../capsule/Sheet';
import { Users } from '../capsule/CapsuleIcons';
import { Clock } from '../create/CreateIcons';
import ModeTabs from '../create/ModeTabs';
import MonthGrid, { monthIndex } from '../create/MonthGrid';
import TimeRow from '../create/TimeRow';
import { useTheme } from '../../context/ThemeContext';
import { haptics } from '../../lib/haptics';
import { dayLabel, quickDates, whenLabel } from '../../lib/editCapsule';
import type { UnlockMode } from '../../types/database';

type Choice = { unlockMode: UnlockMode; unlockAt: Date };

const minute = (d: Date) => Math.floor(d.getTime() / 60_000);
const startFrom = (c: Choice) => ({
  unlockMode: c.unlockMode, unlockAt: c.unlockAt, month: monthIndex(c.unlockAt), timeOpen: false,
});

/** Edits a copy: the white button hands it to the screen, closing drops it. */
export default function EditDateSheet({ visible, onClose, value, saved, people, onDone }: {
  visible: boolean;
  onClose: () => void;
  value: Choice;
  /** What's on the server now. */
  saved: Choice;
  /** Joined members, the owner included. */
  people: number;
  onDone: (next: Choice) => void;
}) {
  const { accentColor } = useTheme();
  const [state, setState] = useState(() => startFrom(value));
  const [wasVisible, setWasVisible] = useState(visible);
  const [, recheck] = useState(0);
  const scroll = useRef<ScrollView>(null);
  // Reset during render, so a reopened sheet never shows the last edit.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setState(startFrom(value));
  }

  const { unlockMode, unlockAt, month, timeOpen } = state;
  const now = new Date();
  const together = unlockMode === 'proximity';
  const past = !together && unlockAt.getTime() <= now.getTime();
  const quick = quickDates(now, unlockAt);

  const choose = (date: Date) => setState(s => ({ ...s, unlockAt: date, month: monthIndex(date) }));
  const setClock = (day: Date, hours: number, minutes: number) => {
    const next = new Date(day);
    next.setHours(hours, minutes, 0, 0);
    choose(next);
  };

  const done = () => {
    // The chosen time may have passed while the sheet sat open.
    if (!together && unlockAt.getTime() <= Date.now()) {
      haptics.warning();
      recheck(n => n + 1);
      return;
    }
    onDone({ unlockMode, unlockAt });
  };

  const label = together ? 'Set to open when together'
    : past ? 'Pick a time in the future'
    : `Set ${whenLabel(unlockAt, now)}`;

  return (
    <Sheet visible={visible} onClose={onClose} title="When does it open?" tall>
      <View style={styles.content}>
        <ScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
          alwaysBounceVertical={false}
          onContentSizeChange={() => { if (timeOpen) scroll.current?.scrollToEnd(); }}
        >
          <ModeTabs size="large" value={unlockMode} onChange={mode => setState(s => ({ ...s, unlockMode: mode, timeOpen: false }))} />
          <View style={styles.savedRow}>
            <Clock size={16} strokeWidth={2} color="#888888" />
            <Text style={styles.saved} maxFontSizeMultiplier={1.3}>
              Now set for {saved.unlockMode === 'proximity' ? 'when you’re together' : whenLabel(saved.unlockAt, now)}
            </Text>
          </View>

          {together ? (
            <View style={styles.together}>
              <Users size={28} color={accentColor} />
              <Text style={styles.togetherTitle} maxFontSizeMultiplier={1.3}>No date needed</Text>
              <Text style={styles.togetherText} maxFontSizeMultiplier={1.3}>
                It opens for everyone once you’re all in the same place and each of you has checked in.
              </Text>
            </View>
          ) : (
            <>
              {[0, 2].map(i => (
                <View key={i} style={styles.pair}>
                  {quick.slice(i, i + 2).map(q => {
                    const on = minute(q.date) === minute(unlockAt);
                    return (
                      <PressableScale
                        key={q.label}
                        style={[styles.quick, on && { backgroundColor: `${accentColor}29`, borderColor: accentColor }]}
                        haptic={false}
                        onPress={() => { haptics.selection(); choose(q.date); }}
                        accessibilityRole="button"
                        accessibilityLabel={`${q.label}, ${dayLabel(q.date, now)}`}
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={styles.quickLabel} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>{q.label}</Text>
                        <Text style={styles.quickDate} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>{dayLabel(q.date, now)}</Text>
                      </PressableScale>
                    );
                  })}
                </View>
              ))}
              <View style={styles.grid}>
                <MonthGrid
                  month={month}
                  onMonthChange={m => setState(s => ({ ...s, month: m }))}
                  selected={unlockAt}
                  onSelect={day => setClock(day, unlockAt.getHours(), unlockAt.getMinutes())}
                  minDate={new Date(now.getFullYear(), now.getMonth(), now.getDate())}
                />
              </View>
              <TimeRow
                value={unlockAt}
                open={timeOpen}
                onToggle={() => setState(s => ({ ...s, timeOpen: !s.timeOpen }))}
                onChange={(hours, minutes) => setClock(unlockAt, hours, minutes)}
              />
              {people > 1 ? (
                <Text style={styles.note} maxFontSizeMultiplier={1.3}>This moves the countdown for all {people} people.</Text>
              ) : null}
            </>
          )}
        </ScrollView>

        <PressableScale
          style={[styles.done, past && styles.doneOff]}
          disabled={past}
          onPress={done}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: past }}
        >
          <Text style={styles.doneText} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>{label}</Text>
        </PressableScale>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, gap: 12 },
  scroll: { flex: 1 },
  body: { gap: 8 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 2 },
  saved: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: '#888888' },
  grid: { marginTop: 10, marginBottom: 4 },
  pair: { flexDirection: 'row', gap: 8 },
  quick: {
    flex: 1, minHeight: 52, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6,
    backgroundColor: '#242424', borderWidth: 1, borderColor: '#242424', borderRadius: 14,
  },
  quickLabel: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  quickDate: { fontSize: 13, fontWeight: '500', color: '#888888' },
  note: { fontSize: 13, fontWeight: '500', color: '#888888', textAlign: 'center', marginTop: 4 },
  together: { alignItems: 'center', gap: 8, backgroundColor: '#242424', borderRadius: 14, padding: 24 },
  togetherTitle: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  togetherText: { fontSize: 13, lineHeight: 19, fontWeight: '500', color: '#888888', textAlign: 'center' },
  done: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', paddingHorizontal: 16 },
  doneOff: { opacity: 0.4 },
  doneText: { fontSize: 17, fontWeight: '700', color: '#0A0A0A' },
});
