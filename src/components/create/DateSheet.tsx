import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { eventQuestion, suggestDates, Suggestion, withEventDay } from '../../lib/createFlow';
import { dayAndTimeText, dayText, timeText } from '../../lib/dateText';
import { haptics } from '../../lib/haptics';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import type { OccasionKey } from '../../lib/awardPool';
import PressableScale from '../PressableScale';
import CreateButton from './CreateButton';
import Sheet from '../capsule/Sheet';
import { Users } from '../capsule/CapsuleIcons';
import { Calendar, Clock, MOMENT_STYLE, Sun } from './CreateIcons';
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

type Editing = { d: CreateDraft; month: number; open: 'event' | 'time' | null };
const startFrom = (d: CreateDraft): Editing => ({ d, month: monthIndex(d.unlockAt), open: null });

/** Create's and Edit's opening date. Edits a copy of the draft: the white button commits it, closing drops it. */
export default function DateSheet({ visible, onClose, onClosed, draft, saved, note, onDone }: {
  visible: boolean;
  onClose: () => void;
  onClosed?: () => void;
  draft: CreateDraft;
  /** What's on the server now, on Edit. */
  saved?: Pick<CreateDraft, 'unlockMode' | 'unlockAt'>;
  /** Above the button once the date changes: who it affects, on Edit. */
  note?: string | null;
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
    : `Opens ${dayAndTimeText(d.unlockAt, now)}`;
  const HeadingIcon = MOMENT_STYLE[d.occasion].Icon;

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={onClosed} title="When does it open?">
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

          {saved && (
            <View style={styles.savedRow}>
              <Clock size={16} strokeWidth={2} color="#888888" />
              <Text style={styles.saved} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Now set for {saved.unlockMode === 'proximity' ? 'when you’re together' : dayAndTimeText(saved.unlockAt, now)}
              </Text>
            </View>
          )}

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
                    value={dayText(d.eventDay, now)}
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
                            <SuggestionTile
                              key={s.id}
                              Icon={iconFor(s, d.occasion)}
                              label={s.label}
                              // A date in another year shows its year in place of the time.
                              sub={s.date.getFullYear() === now.getFullYear()
                                ? `${dayText(s.date, now)} · ${timeText(s.date)}`
                                : dayText(s.date, now)}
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
        {!past && !together && note && saved && minute(d.unlockAt) !== minute(saved.unlockAt) ? (
          <Text style={styles.note} maxFontSizeMultiplier={MAX_FONT_SCALE}>{note}</Text>
        ) : null}
        <CreateButton label={label} onPress={done} disabled={past} />
      </View>
    </Sheet>
  );
}

const iconFor = ({ label }: Suggestion, occasion: OccasionKey) =>
  /^(Next morning|Tonight|Tomorrow)$/.test(label) ? Sun
    : /anniversary|birthday/i.test(label) ? MOMENT_STYLE[occasion].Icon
    : Calendar;

/** One date on offer. UploadDateSheet's tiles are these too. */
export function SuggestionTile({ Icon, label, sub, selected, onPress }: {
  Icon?: typeof Calendar;
  label: string;
  sub?: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { accentColor } = useTheme();
  return (
    <PressableScale
      style={[styles.pick, selected && { backgroundColor: `${accentColor}29`, borderColor: accentColor, borderWidth: 1.5 }]}
      haptic={false}
      onPress={() => { haptics.selection(); onPress(); }}
      accessibilityRole="button"
      accessibilityLabel={sub ? `${label}, ${sub}` : label}
      accessibilityState={{ selected }}
    >
      {/* The thicker selected border takes its half point from the padding. */}
      <View style={selected && styles.pickInset}>
        <View style={[styles.pickTitle, !!sub && styles.pickTitleOver]}>
          {Icon ? <Icon size={15} strokeWidth={2.2} color={selected ? accentColor : '#FFFFFF'} /> : null}
          <Text style={[styles.pickLabel, selected && { color: accentColor }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {label}
          </Text>
        </View>
        {sub ? <Text style={styles.pickWhen} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_FONT_SCALE}>{sub}</Text> : null}
      </View>
    </PressableScale>
  );
}

// Heights are kept tight so that, with the event day row and six week rows,
// everything still fits a 393x852 screen. Smaller screens scroll the body.
const styles = StyleSheet.create({
  content: { flexShrink: 1, gap: 12 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 9 },
  bodyRoomy: { gap: 12 },
  card: { backgroundColor: '#242424', borderRadius: 14 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  saved: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: '#888888' },
  note: { fontSize: 13, fontWeight: '500', color: '#888888', textAlign: 'center' },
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
  pickTitle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pickTitleOver: { marginBottom: 3 },
  pickLabel: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  pickWhen: { fontSize: 12, fontWeight: '500', color: '#888888' },
  together: { alignItems: 'center', gap: 8, backgroundColor: '#242424', borderRadius: 14, padding: 24 },
  togetherTitle: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  togetherText: { fontSize: 13, lineHeight: 19, fontWeight: '500', color: '#888888', textAlign: 'center' },
  error: { fontSize: 13, fontWeight: '600', color: '#FF3B30', textAlign: 'center' },
});
