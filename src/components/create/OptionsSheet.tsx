import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import DatePickerField, { START_DATE_QUICK_OPTIONS } from '../DatePicker';
import VotingWindowPicker from '../VotingWindowPicker';
import Sheet from '../capsule/Sheet';
import { ChevronRight, Lock, Trophy } from '../capsule/CapsuleIcons';
import { Clock } from './CreateIcons';
import { useTheme } from '../../context/ThemeContext';
import { firstDeadline, shortOpens } from '../../lib/createFlow';
import type { CreateDraft, FieldErrors, PatchDraft } from './types';

type Panel = 'start' | 'close' | 'opens' | 'voting';

// DatePickerField and VotingWindowPicker draw inline; only their info tooltips
// open a Modal, and that nests inside this sheet's Modal, which iOS allows.
export default function OptionsSheet({ visible, onClose, draft, patch, errors, liveSupported }: {
  visible: boolean;
  onClose: () => void;
  draft: CreateDraft;
  patch: PatchDraft;
  errors: FieldErrors;
  liveSupported: boolean;
}) {
  const { accentColor } = useTheme();
  const [panel, setPanel] = useState<Panel | null>(null);
  useEffect(() => {
    if (visible) setPanel(errors.startAt ? 'start' : errors.closeAt ? 'close' : errors.votingHours ? 'voting' : null);
  }, [visible]);

  const toggle = (next: Panel) => () => setPanel(p => (p === next ? null : next));
  const together = draft.unlockMode === 'proximity';
  const when = (date: Date) => shortOpens({ ...draft, unlockMode: 'time', unlockAt: date });
  const hours = `${draft.votingHours} ${draft.votingHours === 1 ? 'hour' : 'hours'}`;
  const timelineError = errors.startAt ?? errors.closeAt ?? errors.unlockAt;

  return (
    <Sheet visible={visible} onClose={onClose} title="More options">
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.heading} maxFontSizeMultiplier={1.3} accessibilityRole="header">Timeline</Text>
        <View style={styles.card}>
          <View style={styles.connector} pointerEvents="none">
            {Array.from({ length: 30 }, (_, i) => <View key={i} style={styles.connectorDot} />)}
          </View>
          <Step
            label="Uploads open"
            value={draft.startAt ? when(draft.startAt) : 'Now'}
            onPress={toggle('start')}
          />
          <View style={styles.stepDivider} />
          <Step
            label="Uploads close"
            value={draft.closeAt ? when(draft.closeAt) : 'When it opens'}
            onPress={toggle('close')}
          />
          <View style={styles.stepDivider} />
          <Step
            label="Opens"
            value={together ? 'When together' : shortOpens(draft)}
            accent={accentColor}
            onPress={together ? undefined : toggle('opens')}
          />
        </View>
        {timelineError ? <Text style={styles.error} maxFontSizeMultiplier={1.3}>{timelineError}</Text> : null}

        {panel === 'start' && (
          <DatePickerField
            label="Starts"
            optional
            value={draft.startAt}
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
            value={draft.closeAt}
            onChange={closeAt => patch({ closeAt: closeAt && !draft.closeAt ? firstDeadline(draft, closeAt, new Date()) : closeAt })}
            contextLabel="No one can add photos after this date"
            tooltip={{
              title: 'Uploads Deadline',
              body: 'After this date, no one (including you) can add new photos or videos to the capsule. The contents are then sealed until the unlock date.\n\nLeave it off if you want members to keep uploading right up until unlock.',
            }}
          />
        )}
        {panel === 'opens' && !together && (
          <DatePickerField
            label="Unlock Date"
            value={draft.unlockAt}
            onChange={unlockAt => { if (unlockAt) patch({ unlockAt, unlockPicked: true }); }}
            contextLabel="Capsule unlocks for everyone"
            initialValueIsDefault={!draft.unlockPicked}
            rangeStart={draft.startAt}
          />
        )}

        <Text style={[styles.heading, styles.headingGap]} maxFontSizeMultiplier={1.3} accessibilityRole="header">Settings</Text>
        <View style={styles.card}>
          <Setting
            icon={<Lock size={18} color="#FC6A5B" strokeWidth={2.2} />}
            tint="#FC6A5B2E"
            title="Keep it a surprise"
            sub="Even you can’t peek until it opens"
          >
            <Toggle label="Keep it a surprise" value={draft.surprise} onChange={surprise => patch({ surprise })} />
          </Setting>
          {liveSupported && (
            <>
              <View style={styles.settingDivider} />
              <Setting
                icon={<Clock size={18} color="#5AC8FA" strokeWidth={2.2} />}
                tint="#5AC8FA2E"
                title="Live countdown"
                sub="On your lock screen until it opens"
              >
                <Toggle label="Live countdown" value={draft.liveActivity} onChange={liveActivity => patch({ liveActivity })} />
              </Setting>
            </>
          )}
          <View style={styles.settingDivider} />
          <PressableScale
            scaleTo={0.98}
            onPress={toggle('voting')}
            accessibilityRole="button"
            accessibilityLabel={`Awards voting, ${hours}`}
          >
            <Setting
              icon={<Trophy size={18} color="#FF9F0A" strokeWidth={2.2} />}
              tint="#FF9F0A2E"
              title="Awards voting"
              sub="Starts right after the reveal"
            >
              <View style={styles.value}>
                <Text style={styles.valueText} maxFontSizeMultiplier={1.3}>{hours}</Text>
                <ChevronRight size={16} color="#888888" strokeWidth={2} />
              </View>
            </Setting>
          </PressableScale>
        </View>
        {panel === 'voting' && (
          <VotingWindowPicker value={draft.votingHours} onChange={votingHours => patch({ votingHours })} />
        )}
        {errors.votingHours ? <Text style={styles.error} maxFontSizeMultiplier={1.3}>{errors.votingHours}</Text> : null}

        <Text style={styles.footnote} maxFontSizeMultiplier={1.3}>Surprise mode can’t be changed after you lock it.</Text>
      </ScrollView>
    </Sheet>
  );
}

/** One timeline row. `accent` marks the step everything leads to; no `onPress` means it can't be changed. */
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
      <Text style={styles.stepLabel} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>{label}</Text>
      <View style={[styles.valuePill, accent ? { backgroundColor: `${accent}2E` } : null]}>
        <Text style={[styles.valuePillText, accent ? { color: accent } : null]} maxFontSizeMultiplier={1.3}>{value}</Text>
        {onPress ? <ChevronRight size={14} color={accent ?? '#888888'} strokeWidth={2} /> : null}
      </View>
    </PressableScale>
  );
}

function Setting({ icon, tint, title, sub, children }: {
  icon: React.ReactNode; tint: string; title: string; sub: string; children: React.ReactNode;
}) {
  return (
    <View style={styles.setting}>
      <View style={[styles.settingIcon, { backgroundColor: tint }]}>{icon}</View>
      <View style={styles.settingText}>
        <Text style={styles.stepTitle} maxFontSizeMultiplier={1.3}>{title}</Text>
        <Text style={styles.sub} maxFontSizeMultiplier={1.3}>{sub}</Text>
      </View>
      {children}
    </View>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (on: boolean) => void }) {
  return (
    <Switch
      value={value}
      onValueChange={onChange}
      trackColor={{ false: '#2A2A2A', true: '#30D158' }}
      thumbColor="#FFFFFF"
      ios_backgroundColor="#2A2A2A"
      accessibilityLabel={label}
      style={styles.switch}
    />
  );
}

const styles = StyleSheet.create({
  // Shrinks inside the sheet's height cap and scrolls the rest.
  scroll: { flexShrink: 1, flexGrow: 0 },
  content: { gap: 10 },
  heading: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  headingGap: { marginTop: 16 },
  card: { backgroundColor: '#242424', borderWidth: 1, borderColor: '#2A2A2A', borderRadius: 18, overflow: 'hidden' },

  // Runs from the first dot's centre to the last's, behind the dots.
  connector: { position: 'absolute', left: 21, top: 28, bottom: 28, width: 2, overflow: 'hidden', gap: 4 },
  connectorDot: { width: 2, height: 2, backgroundColor: '#555555' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 55, paddingLeft: 16, paddingRight: 14, paddingVertical: 14 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#888888', backgroundColor: '#242424' },
  stepLabel: { flex: 1, fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  stepTitle: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  valuePill: {
    flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, backgroundColor: '#3A3A3A',
    paddingLeft: 10, paddingRight: 8, paddingVertical: 5,
  },
  valuePillText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  stepDivider: { height: 1, marginRight: 54, backgroundColor: '#333333' },

  // React Native's own style pins it to the top.
  switch: { alignSelf: 'center' },
  setting: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12 },
  settingIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  settingText: { flex: 1, gap: 2 },
  settingDivider: { height: 1, marginRight: 62, backgroundColor: '#333333' },
  sub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  value: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  valueText: { fontSize: 15, fontWeight: '600', color: '#888888' },

  footnote: { fontSize: 13, fontWeight: '500', lineHeight: 18, color: '#888888' },
  error: { fontSize: 13, fontWeight: '500', color: '#FF3B30' },
});
