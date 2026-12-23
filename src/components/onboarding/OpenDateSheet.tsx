import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { haptics } from '../../lib/haptics';
import { quickDates } from '../../lib/onboardingFlow';
import PressableScale from '../PressableScale';
import { Close } from '../capsule/CapsuleIcons';
import Sheet from '../capsule/Sheet';
import MonthGrid, { monthIndex } from '../create/MonthGrid';
import TimeRow from '../create/TimeRow';

const day = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const clock = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** Edits a copy of the date: the white button commits it, closing drops it. */
export default function OpenDateSheet({ visible, value, onClose, onDone }: {
  visible: boolean;
  value: Date;
  onClose: () => void;
  onDone: (date: Date) => void;
}) {
  const { accentColor } = useTheme();
  const [date, setDate] = useState(value);
  const [month, setMonth] = useState(() => monthIndex(value));
  const [timeOpen, setTimeOpen] = useState(false);
  const [wasVisible, setWasVisible] = useState(visible);
  const [, recheck] = useState(0);
  // Reset during render, so a reopened sheet never shows the last edit.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setDate(value); setMonth(monthIndex(value)); setTimeOpen(false); }
  }

  const now = new Date();
  const past = date.getTime() <= now.getTime();
  const choose = (next: Date) => { setDate(next); setMonth(monthIndex(next)); };
  const at = (base: Date, hours: number, minutes: number) => {
    const next = new Date(base);
    next.setHours(hours, minutes, 0, 0);
    return next;
  };
  const picks = quickDates(now, date);
  const label = `Opens ${day(date)} · ${clock(date)}`;

  const done = () => {
    // The chosen time may have passed while the sheet sat open.
    if (date.getTime() <= Date.now()) {
      haptics.warning();
      recheck(n => n + 1);
      return;
    }
    onDone(date);
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      header={
        <View>
          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3} accessibilityRole="header">
              When does it open?
            </Text>
            <PressableScale style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
              <Close size={16} color="#FFFFFF" />
            </PressableScale>
          </View>
          <Text style={styles.sub} maxFontSizeMultiplier={1.3}>Capsule unlocks for everyone</Text>
        </View>
      }
    >
      <View style={styles.content}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} alwaysBounceVertical={false}>
          {[0, 2].map(i => (
            <View key={i} style={styles.pair}>
              {picks.slice(i, i + 2).map(p => (
                <PressableScale
                  key={p.label}
                  style={[styles.pick, p.date.getTime() === date.getTime() && { borderColor: accentColor }]}
                  haptic={false}
                  onPress={() => { haptics.selection(); choose(p.date); }}
                  accessibilityRole="button"
                  accessibilityLabel={`${p.label}, ${day(p.date)}`}
                >
                  <Text style={styles.pickLabel} maxFontSizeMultiplier={1.3}>{p.label}</Text>
                  <Text style={styles.pickDate} maxFontSizeMultiplier={1.3}>{day(p.date)}</Text>
                </PressableScale>
              ))}
            </View>
          ))}
          <View style={styles.month}>
            <MonthGrid
              month={month}
              onMonthChange={setMonth}
              selected={date}
              onSelect={d => choose(at(d, date.getHours(), date.getMinutes()))}
              minDate={new Date(now.getFullYear(), now.getMonth(), now.getDate())}
            />
          </View>
          <TimeRow value={date} open={timeOpen} onToggle={() => setTimeOpen(o => !o)} onChange={(h, m) => choose(at(date, h, m))} />
        </ScrollView>

        {past && (
          <Text style={styles.error} maxFontSizeMultiplier={1.3} accessibilityLiveRegion="polite">
            That time has already passed. Pick a later one.
          </Text>
        )}
        <PressableScale
          style={[styles.done, past && styles.doneOff]}
          disabled={past}
          onPress={done}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: past }}
        >
          <Text style={styles.doneText} numberOfLines={1} maxFontSizeMultiplier={1.3}>{label}</Text>
        </PressableScale>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flexShrink: 1, fontSize: 24, fontWeight: '800', letterSpacing: -0.48, color: '#FFFFFF' },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center' },
  sub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  // The sheet already puts 16 under its header; the design has 14.
  content: { flexShrink: 1, gap: 12, marginTop: -2 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 10 },
  pair: { flexDirection: 'row', gap: 10 },
  pick: {
    flex: 1, height: 58, borderRadius: 14, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: '#242424',
    justifyContent: 'center', gap: 2, paddingHorizontal: 14,
  },
  // With the body's gap, 24 under the picks.
  month: { marginTop: 14 },
  pickLabel: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  pickDate: { fontSize: 12, fontWeight: '500', color: '#888888' },
  error: { fontSize: 13, fontWeight: '600', color: '#FF3B30', textAlign: 'center' },
  done: { height: 52, borderRadius: 100, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  doneOff: { opacity: 0.4 },
  doneText: { fontSize: 16, fontWeight: '700', color: '#0A0A0A' },
});
