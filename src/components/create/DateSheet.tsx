import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { eventQuestion, suggestDates, Suggestion, withEventDay } from '../../lib/createFlow';
import { haptics } from '../../lib/haptics';
import type { OccasionKey } from '../../lib/awardPool';
import PressableScale from '../PressableScale';
import RollingText from '../RollingText';
import Sheet from '../capsule/Sheet';
import { Close, Users } from '../capsule/CapsuleIcons';
import { Calendar, MOMENT_STYLE, Sun } from './CreateIcons';
import ModeTabs from './ModeTabs';
import MonthGrid, { monthIndex } from './MonthGrid';
import TimeRow, { ValueRow } from './TimeRow';
import type { CreateDraft } from './types';

const SUGGESTED_FOR: Record<OccasionKey, string> = {
  wedding: 'Suggested for a wedding',
  vacation: 'Suggested for a trip',
  party: 'Suggested for a party',
  milestone: 'Suggested for a milestone',
  baby: 'Suggested for a baby',
  general: 'A few good times',
};

const minute = (d: Date) => Math.floor(d.getTime() / 60_000);

/** "Sun, Dec 27"; the year only for dates most of a year away or more. */
const isFar = (d: Date) => Math.abs(d.getTime() - Date.now()) > 330 * 86_400_000;
const dayText = (d: Date) => d.toLocaleDateString('en-US', {
  weekday: 'short', month: 'short', day: 'numeric', ...(isFar(d) ? { year: 'numeric' } : null),
});
const timeText = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

type Editing = { d: CreateDraft; month: number; open: 'event' | 'time' | null };
const startFrom = (d: CreateDraft): Editing => ({ d, month: monthIndex(d.unlockAt), open: null });

/** Edits a copy of the draft: the white button commits it, closing drops it. */
export default function DateSheet({ visible, onClose, draft, onDone }: {
  visible: boolean;
  onClose: () => void;
  draft: CreateDraft;
  onDone: (next: CreateDraft) => void;
}) {
  const { accentColor } = useTheme();
  const [state, setState] = useState(() => startFrom(draft));
  const [wasVisible, setWasVisible] = useState(visible);
  const [, recheck] = useState(0);
  const scroll = useRef<ScrollView>(null);
  // Reset during render, so a reopened sheet never shows the last edit.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setState(startFrom(draft));
  }

  const { d, month, open } = state;
  const now = new Date();
  const together = d.unlockMode === 'proximity';
  const past = !together && d.unlockAt.getTime() <= now.getTime();
  const question = eventQuestion(d.occasion);
  const pickingEvent = !!question && open === 'event';
  const suggestions = suggestDates(d.occasion, d.eventDay, now);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const chooseDate = (unlockAt: Date) => setState(s => ({
    ...s, d: { ...s.d, unlockAt, unlockPicked: true }, month: monthIndex(unlockAt),
  }));

  const chooseDay = (day: Date) => {
    const next = new Date(day);
    next.setHours(d.unlockAt.getHours(), d.unlockAt.getMinutes(), 0, 0);
    chooseDate(next);
  };

  const chooseTime = (hours: number, minutes: number) => {
    const next = new Date(d.unlockAt);
    next.setHours(hours, minutes, 0, 0);
    chooseDate(next);
  };

  const chooseEventDay = (day: Date) => setState(s => {
    const next = withEventDay(s.d, day, new Date());
    return { d: next, month: monthIndex(next.unlockAt), open: null };
  });

  const toggle = (row: 'event' | 'time') => setState(s => {
    const next = s.open === row ? null : row;
    return { ...s, open: next, month: monthIndex(next === 'event' ? s.d.eventDay : s.d.unlockAt) };
  });

  const done = () => {
    // The chosen time may have passed while the sheet sat open.
    if (!together && d.unlockAt.getTime() <= Date.now()) {
      haptics.warning();
      recheck(n => n + 1);
      return;
    }
    onDone(d);
  };

  const label = together
    ? 'Opens when you’re together'
    : `Opens ${dayText(d.unlockAt)} · ${timeText(d.unlockAt)}`;
  const HeadingIcon = MOMENT_STYLE[d.occasion].Icon;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      header={
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3} accessibilityRole="header">
            When does it open?
          </Text>
          <PressableScale style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
            <Close size={16} strokeWidth={2} color="#FFFFFF" />
          </PressableScale>
        </View>
      }
    >
      <View style={styles.content}>
        <ScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={[styles.body, !question && styles.bodyRoomy]}
          showsVerticalScrollIndicator={false}
          alwaysBounceVertical={false}
          onContentSizeChange={() => { if (open === 'time') scroll.current?.scrollToEnd(); }}
        >
          <ModeTabs
            size="large"
            value={d.unlockMode}
            onChange={unlockMode => setState(s => ({ d: { ...s.d, unlockMode }, month: monthIndex(s.d.unlockAt), open: null }))}
          />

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
              {question && (
                <View style={styles.card}>
                  <ValueRow
                    compact
                    icon={<Calendar size={18} strokeWidth={2} color="#FFFFFF" />}
                    label={question}
                    value={dayText(d.eventDay)}
                    open={pickingEvent}
                    onPress={() => toggle('event')}
                  />
                </View>
              )}

              {pickingEvent ? (
                <MonthGrid
                  key="event"
                  month={month}
                  onMonthChange={m => setState(s => ({ ...s, month: m }))}
                  selected={d.eventDay}
                  onSelect={chooseEventDay}
                />
              ) : (
                <>
                  {suggestions.length > 0 && (
                    <View style={styles.suggested}>
                      <View style={styles.heading}>
                        <HeadingIcon size={14} strokeWidth={2} color={accentColor} />
                        <Text style={styles.headingText} maxFontSizeMultiplier={1.3}>{SUGGESTED_FOR[d.occasion]}</Text>
                      </View>
                      {[0, 2].filter(i => i < suggestions.length).map(i => (
                        <View key={i} style={styles.pair}>
                          {suggestions.slice(i, i + 2).map(s => (
                            <Pick
                              key={s.id}
                              suggestion={s}
                              occasion={d.occasion}
                              selected={minute(s.date) === minute(d.unlockAt)}
                              onPress={() => chooseDate(s.date)}
                            />
                          ))}
                          {i + 1 === suggestions.length && <View style={styles.spacer} />}
                        </View>
                      ))}
                    </View>
                  )}

                  <MonthGrid
                    key="opens"
                    month={month}
                    onMonthChange={m => setState(s => ({ ...s, month: m }))}
                    selected={d.unlockAt}
                    onSelect={chooseDay}
                    minDate={startOfToday}
                    marked={question ? d.eventDay : undefined}
                    markedLabel="event day"
                  />

                  <TimeRow value={d.unlockAt} open={open === 'time'} onToggle={() => toggle('time')} onChange={chooseTime} />
                </>
              )}
            </>
          )}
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
          <RollingText text={label} distance={16} style={styles.doneText} maxFontSizeMultiplier={1.3} />
        </PressableScale>
      </View>
    </Sheet>
  );
}

function Pick({ suggestion, occasion, selected, onPress }: {
  suggestion: Suggestion;
  occasion: OccasionKey;
  selected: boolean;
  onPress: () => void;
}) {
  const { accentColor } = useTheme();
  const { label, date } = suggestion;
  const Icon = /^(Next morning|Tonight|Tomorrow)$/.test(label) ? Sun
    : /anniversary|birthday/i.test(label) ? MOMENT_STYLE[occasion].Icon
    : Calendar;
  // A far date shows its year in place of the time, as in Figma.
  const when = isFar(date) ? dayText(date) : `${dayText(date)} · ${timeText(date)}`;
  return (
    <PressableScale
      style={[styles.pick, selected && { backgroundColor: `${accentColor}29`, borderColor: accentColor, borderWidth: 1.5 }]}
      haptic={false}
      onPress={() => { haptics.selection(); onPress(); }}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${when}`}
      accessibilityState={{ selected }}
    >
      {/* The thicker selected border takes its half point from the padding. */}
      <View style={selected && styles.pickInset}>
        <View style={styles.pickTitle}>
          <Icon size={15} strokeWidth={2.2} color={selected ? accentColor : '#FFFFFF'} />
          <Text style={[styles.pickLabel, selected && { color: accentColor }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>
            {label}
          </Text>
        </View>
        <Text style={styles.pickWhen} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>{when}</Text>
      </View>
    </PressableScale>
  );
}

// Heights are kept tight so that, with the event day row and six week rows,
// everything still fits a 393x852 screen. Smaller screens scroll the body.
const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flexShrink: 1, fontSize: 22, fontWeight: '800', letterSpacing: -0.22, color: '#FFFFFF' },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center' },
  content: { flexShrink: 1, gap: 12 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 7 },
  bodyRoomy: { gap: 12 },
  card: { backgroundColor: '#242424', borderRadius: 14 },
  suggested: { gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headingText: { fontSize: 13, fontWeight: '600', color: '#888888' },
  pair: { flexDirection: 'row', gap: 8 },
  spacer: { flex: 1 },
  pick: {
    flex: 1, backgroundColor: '#242424', borderWidth: 1, borderColor: '#2A2A2A', borderRadius: 14,
    paddingLeft: 12, paddingRight: 10, paddingVertical: 8,
  },
  pickInset: { margin: -0.5 },
  pickTitle: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 },
  pickLabel: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  pickWhen: { fontSize: 12, fontWeight: '500', color: '#888888' },
  together: { alignItems: 'center', gap: 8, backgroundColor: '#242424', borderRadius: 14, padding: 24 },
  togetherTitle: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  togetherText: { fontSize: 13, lineHeight: 19, fontWeight: '500', color: '#888888', textAlign: 'center' },
  error: { fontSize: 13, fontWeight: '600', color: '#FF3B30', textAlign: 'center' },
  done: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderRadius: 16, paddingVertical: 16 },
  doneOff: { opacity: 0.4 },
  doneText: { fontSize: 16, fontWeight: '700', color: '#0A0A0A' },
});
