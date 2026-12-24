import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import PressableScale from '../PressableScale';
import DatePickerField, { START_DATE_QUICK_OPTIONS } from '../DatePicker';
import Sheet from '../capsule/Sheet';
import { useAfterClose } from '../capsule/SheetAfterClose';
import { ChevronRight } from '../capsule/CapsuleIcons';
import { PLACEHOLDER_COLOR, useTheme } from '../../context/ThemeContext';
import { firstDeadline } from '../../lib/createFlow';
import { dayLabel, EditForm, toDraft, whenLabel } from '../../lib/editCapsule';
import type { FieldErrors } from '../create/types';

const PRESETS = [{ hours: 24, label: '1 day' }, { hours: 48, label: '2 days' }, { hours: 168, label: '7 days' }];

// DatePickerField draws inline; only its info tooltip opens a Modal, and that
// nests inside this sheet's Modal, which iOS allows.
export default function EditOptionsSheet({ visible, onClose, form, patch, errors, liveSupported, surprise, onOpenDate }: {
  visible: boolean;
  onClose: () => void;
  form: EditForm;
  patch: (patch: Partial<EditForm>) => void;
  errors: FieldErrors;
  liveSupported: boolean;
  surprise: boolean;
  /** Called once this sheet is gone: iOS can't stack Modals. */
  onOpenDate: () => void;
}) {
  const { accentColor } = useTheme();
  const { closeThen, flush } = useAfterClose(onClose);
  const [panel, setPanel] = useState<'start' | 'close' | null>(null);
  useEffect(() => {
    if (visible) setPanel(errors.startAt ? 'start' : errors.closeAt ? 'close' : null);
  }, [visible]);

  const now = new Date();
  const together = form.unlockMode === 'proximity';
  const toggle = (next: 'start' | 'close') => () => setPanel(p => (p === next ? null : next));
  const error = errors.startAt ?? errors.closeAt ?? errors.votingHours;

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={flush} title="More options">
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.heading} maxFontSizeMultiplier={1.3} accessibilityRole="header">Timeline</Text>
        <View style={styles.card}>
          <Step label="Uploads open" value={form.startAt ? whenLabel(form.startAt, now) : 'Now'} onPress={toggle('start')} />
          <View style={styles.divider} />
          <Step label="Uploads close" value={form.closeAt ? whenLabel(form.closeAt, now) : 'When it opens'} onPress={toggle('close')} />
          <View style={styles.divider} />
          <Step
            label="Opens"
            value={together ? 'When together' : dayLabel(form.unlockAt, now)}
            accent={accentColor}
            onPress={together ? undefined : () => closeThen(onOpenDate)}
          />
        </View>
        {error ? <Text style={styles.error} maxFontSizeMultiplier={1.3}>{error}</Text> : null}

        {panel === 'start' && (
          <DatePickerField
            label="Starts"
            optional
            value={form.startAt}
            onChange={startAt => patch({ startAt })}
            contextLabel="No one can add photos until this date"
            quickOptions={START_DATE_QUICK_OPTIONS}
            toggleOnDefault="now"
            tooltip={{
              title: 'Start Date',
              body: 'Nobody — including you — can add photos or videos until this date arrives. Useful for planning a capsule ahead of an event or trip that hasn\'t happened yet.\n\nLeave it off to let people start adding photos right away.',
            }}
          />
        )}
        {panel === 'close' && (
          <DatePickerField
            label="Uploads Deadline"
            optional
            value={form.closeAt}
            onChange={closeAt => patch({
              closeAt: closeAt && !form.closeAt ? firstDeadline(toDraft(form, new Date()), closeAt, new Date()) : closeAt,
            })}
            contextLabel="No one can add photos after this date"
            tooltip={{
              title: 'Uploads Deadline',
              body: 'After this date, no one (including you) can add new photos or videos to the capsule. The contents are then sealed until the unlock date.\n\nLeave it off if you want members to keep uploading right up until unlock.',
            }}
          />
        )}

        <Text style={[styles.heading, styles.headingGap]} maxFontSizeMultiplier={1.3} accessibilityRole="header">Settings</Text>
        <View style={styles.card}>
          {liveSupported && (
            <>
              <View style={styles.setting}>
                <View style={styles.text}>
                  <Text style={styles.label} maxFontSizeMultiplier={1.3}>Lock screen countdown</Text>
                  <Text style={styles.sub} maxFontSizeMultiplier={1.3}>Members can turn it off for themselves</Text>
                </View>
                <Switch
                  value={form.liveActivity}
                  onValueChange={liveActivity => patch({ liveActivity })}
                  trackColor={{ false: '#2A2A2A', true: accentColor }}
                  thumbColor="#FFFFFF"
                  ios_backgroundColor="#2A2A2A"
                  accessibilityLabel="Lock screen countdown"
                  style={styles.switch}
                />
              </View>
              <View style={styles.divider} />
            </>
          )}
          <Voting hours={form.votingHours} onChange={votingHours => patch({ votingHours })} />
        </View>

        <Text style={styles.footnote} maxFontSizeMultiplier={1.3}>
          Surprise mode is {surprise ? 'on' : 'off'}. It can’t be changed after creating.
        </Text>
      </ScrollView>
    </Sheet>
  );
}

// VotingWindowPicker can't look like this without changing Create, so its own row.
function Voting({ hours, onChange }: { hours: number; onChange: (hours: number) => void }) {
  const { accentColor } = useTheme();
  const [custom, setCustom] = useState(() => !PRESETS.some(p => p.hours === hours));
  const [text, setText] = useState(String(hours));
  const typed = Number(text);
  const valid = typed >= 1 && typed <= 720;

  const chip = (label: string, on: boolean, onPress: () => void) => (
    <PressableScale
      key={label}
      style={[styles.chip, on && { backgroundColor: `${accentColor}29`, borderColor: accentColor }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
    >
      <Text style={[styles.chipText, on && { color: accentColor }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>{label}</Text>
    </PressableScale>
  );

  return (
    <View style={styles.voting}>
      <View style={styles.votingText}>
        <Text style={styles.label} maxFontSizeMultiplier={1.3}>Awards voting</Text>
        <Text style={styles.sub} maxFontSizeMultiplier={1.3}>How long voting stays open after the reveal</Text>
      </View>
      <View style={styles.chips}>
        {PRESETS.map(p => chip(p.label, !custom && p.hours === hours, () => { setCustom(false); onChange(p.hours); }))}
        {chip('Custom', custom, () => { setCustom(true); setText(String(hours)); })}
      </View>
      {custom ? (
        <View style={styles.customRow}>
          <TextInput
            style={[styles.input, !valid && styles.inputBad]}
            value={text}
            onChangeText={next => {
              setText(next);
              const n = Number(next);
              if (Number.isInteger(n) && n >= 1 && n <= 720) onChange(n);
            }}
            keyboardType="number-pad"
            maxLength={3}
            placeholder="48"
            placeholderTextColor={PLACEHOLDER_COLOR}
            accessibilityLabel="Voting hours"
          />
          <Text style={styles.sub} maxFontSizeMultiplier={1.3}>hours, from 1 to 720</Text>
        </View>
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
      <Text style={[styles.label, styles.stepLabel]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>{label}</Text>
      <View style={[styles.pill, accent ? { backgroundColor: `${accent}29` } : null]}>
        <Text style={[styles.pillText, accent ? { color: accent } : null]} maxFontSizeMultiplier={1.3}>{value}</Text>
        {onPress ? <ChevronRight size={14} color={accent ?? '#888888'} strokeWidth={2} /> : null}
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
  stepLabel: { flex: 1 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, backgroundColor: '#242424',
    paddingLeft: 10, paddingRight: 8, paddingVertical: 7,
  },
  pillText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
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
