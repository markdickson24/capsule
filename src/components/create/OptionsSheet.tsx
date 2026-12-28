import React, { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import PressableScale from '../PressableScale';
import Sheet from '../capsule/Sheet';
import { useAfterClose } from '../capsule/SheetAfterClose';
import { ChevronRight } from '../capsule/CapsuleIcons';
import { PLACEHOLDER_COLOR, useTheme } from '../../context/ThemeContext';
import { votingHoursFromDays } from '../../lib/createFlow';
import { durationText, shortDayText, timeText } from '../../lib/dateText';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import type { CreateDraft, FieldErrors } from './types';

const PRESETS = [{ hours: 24, label: '1 day' }, { hours: 48, label: '2 days' }, { hours: 168, label: '7 days' }];

type Settings = Partial<Pick<CreateDraft, 'votingHours' | 'surprise' | 'liveActivity'>>;

/** Create's and Edit's "More options". Dates are picked in their own sheets. */
export default function OptionsSheet({ visible, onClose, draft, patch, errors, liveSupported, onOpenDate, created = false }: {
  visible: boolean;
  onClose: () => void;
  draft: CreateDraft;
  patch: (patch: Settings) => void;
  errors: FieldErrors;
  liveSupported: boolean;
  /** Called once this sheet is gone: iOS can't stack Modals. */
  onOpenDate: (which: 'start' | 'close' | 'date') => void;
  /** The capsule exists (Edit), so surprise mode is only reported. */
  created?: boolean;
}) {
  const { accentColor } = useTheme();
  const { closeThen, flush } = useAfterClose(onClose);
  const now = new Date();
  const together = draft.unlockMode === 'proximity';
  const when = (date: Date) => `${shortDayText(date, now)} at ${timeText(date)}`;
  const open = (which: 'start' | 'close' | 'date') => () => closeThen(() => onOpenDate(which));
  const timelineError = errors.startAt ?? errors.closeAt ?? errors.unlockAt;

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={flush} title="More options">
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.heading} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">Timeline</Text>
        <View style={styles.card}>
          <Step label="Uploads open" value={draft.startAt ? when(draft.startAt) : 'Right away'} onPress={open('start')} />
          <View style={styles.divider} />
          <Step label="Uploads close" value={draft.closeAt ? when(draft.closeAt) : 'When it opens'} onPress={open('close')} />
          <View style={styles.divider} />
          <Step
            label="Opens"
            value={together ? 'When together' : when(draft.unlockAt)}
            accent={accentColor}
            onPress={together ? undefined : open('date')}
          />
        </View>
        {timelineError ? <Text style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>{timelineError}</Text> : null}

        <Text style={[styles.heading, styles.headingGap]} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">Settings</Text>
        <View style={styles.card}>
          {!created && (
            <>
              <Toggle
                title="Keep it a surprise"
                sub="Even you can’t peek until it opens"
                value={draft.surprise}
                onChange={surprise => patch({ surprise })}
              />
              <View style={styles.divider} />
            </>
          )}
          {liveSupported && (
            <>
              <Toggle
                title="Live countdown"
                sub="On the lock screen. People can turn it off for themselves."
                value={draft.liveActivity}
                onChange={liveActivity => patch({ liveActivity })}
              />
              <View style={styles.divider} />
            </>
          )}
          <Voting hours={draft.votingHours} onChange={votingHours => patch({ votingHours })} />
        </View>
        {errors.votingHours ? <Text style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>{errors.votingHours}</Text> : null}

        <Text style={styles.footnote} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {created
            ? `Surprise mode is ${draft.surprise ? 'on' : 'off'}. It can’t be changed after creating.`
            : 'Surprise mode can’t be changed after you lock it.'}
        </Text>
      </ScrollView>
    </Sheet>
  );
}

function Toggle({ title, sub, value, onChange }: {
  title: string; sub: string; value: boolean; onChange: (on: boolean) => void;
}) {
  const { accentColor } = useTheme();
  return (
    <View style={styles.setting}>
      <View style={styles.text}>
        <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>{title}</Text>
        <Text style={styles.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>{sub}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: '#2A2A2A', true: accentColor }}
        thumbColor="#FFFFFF"
        ios_backgroundColor="#2A2A2A"
        accessibilityLabel={title}
        style={styles.switch}
      />
    </View>
  );
}

/** Typed in days. A saved value that isn't whole days stays until something is typed. */
function Voting({ hours, onChange }: { hours: number; onChange: (hours: number) => void }) {
  const { accentColor } = useTheme();
  const wholeDays = hours % 24 === 0;
  const asText = wholeDays ? String(hours / 24) : '';
  const [custom, setCustom] = useState(() => !PRESETS.some(p => p.hours === hours));
  const [text, setText] = useState(asText);
  const typed = votingHoursFromDays(text);
  const over = typed !== null && Number(text) * 24 > typed;
  const bad = over || (typed === null && !(text === '' && !wholeDays));

  const chip = (label: string, on: boolean, onPress: () => void) => (
    <PressableScale
      key={label}
      style={[styles.chip, on && { backgroundColor: `${accentColor}29`, borderColor: accentColor }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
    >
      <Text style={[styles.chipText, on && { color: accentColor }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_FONT_SCALE}>{label}</Text>
    </PressableScale>
  );

  return (
    <View style={styles.voting}>
      <View style={styles.votingText}>
        <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>Awards voting</Text>
        <Text style={styles.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>How long people can vote after it opens</Text>
      </View>
      <View style={styles.chips}>
        {PRESETS.map(p => chip(p.label, !custom && p.hours === hours, () => { setCustom(false); onChange(p.hours); }))}
        {chip('Custom', custom, () => { setCustom(true); setText(asText); })}
      </View>
      {custom ? (
        <>
          {wholeDays ? null : (
            <Text style={styles.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>Now {durationText(hours)}</Text>
          )}
          <View style={styles.customRow}>
            <TextInput
              style={[styles.input, bad && styles.inputBad]}
              value={text}
              onChangeText={next => {
                setText(next);
                const saved = votingHoursFromDays(next);
                if (saved) onChange(saved);
              }}
              onBlur={() => { if (over) setText(String(typed / 24)); }}
              keyboardType="number-pad"
              maxLength={3}
              placeholder="2"
              placeholderTextColor={PLACEHOLDER_COLOR}
              accessibilityLabel="Voting days"
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            />
            <Text style={styles.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>days, from 1 to 30</Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

/** One timeline row. `accent` marks the opening; no `onPress` means it can't be changed. */
function Step({ label, value, accent, onPress }: { label: string; value: string; accent?: string; onPress?: () => void }) {
  return (
    <PressableScale
      style={styles.step}
      scaleTo={0.98}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      accessibilityState={{ disabled: !onPress }}
    >
      <View style={[styles.dot, accent ? { backgroundColor: accent, borderColor: accent } : null]} />
      <Text style={styles.label} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>{label}</Text>
      <View style={styles.end}>
        <View style={[styles.pill, accent ? { backgroundColor: `${accent}29` } : null]}>
          <Text
            style={[styles.pillText, accent ? { color: accent } : null]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {value}
          </Text>
          {onPress ? <ChevronRight size={14} color={accent ?? '#888888'} strokeWidth={2} /> : null}
        </View>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  // Shrinks inside the sheet's height cap and scrolls the rest.
  scroll: { flexShrink: 1, flexGrow: 0 },
  content: { gap: 10 },
  heading: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  headingGap: { marginTop: 8 },
  card: { backgroundColor: '#0A0A0A', borderRadius: 16, overflow: 'hidden' },
  divider: { height: 1, backgroundColor: '#2A2A2A' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 12 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: '#888888' },
  label: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  // Takes what the label leaves, so only the value shrinks.
  end: { flex: 1, alignItems: 'flex-end' },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, backgroundColor: '#242424',
    paddingLeft: 10, paddingRight: 8, paddingVertical: 7,
  },
  pillText: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  setting: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  text: { flex: 1, gap: 2 },
  sub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  // React Native's own style pins it to the top.
  switch: { alignSelf: 'center' },
  voting: { padding: 14, gap: 12 },
  // Not `text`: flex: 1 would collapse it in this column.
  votingText: { gap: 2 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: {
    flex: 1, height: 44, borderRadius: 22, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#242424', borderWidth: 1, borderColor: '#242424',
  },
  chipText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  customRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: {
    width: 96, height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#2A2A2A',
    backgroundColor: '#242424', color: '#FFFFFF', fontSize: 16, textAlign: 'center',
  },
  inputBad: { borderColor: '#FF3B30' },
  footnote: { fontSize: 13, fontWeight: '500', lineHeight: 18, color: '#888888' },
  error: { fontSize: 13, fontWeight: '500', color: '#FF6961' },
});
