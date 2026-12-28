import React, { useEffect, useState } from 'react';
import { PixelRatio, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import RollingText from '../RollingText';
import PressableScale from '../PressableScale';
import HeroImage from '../capsule/HeroImage';
import { ImageIcon, Lock } from '../capsule/CapsuleIcons';
import { MOMENT_STYLE } from './CreateIcons';
import { MOMENTS } from '../../lib/createFlow';
import { heroUnits } from '../../lib/homeCapsules';
import type { CreateDraft, FieldErrors, NodeRef } from './types';

// One outer size with or without a cover: the moment card grows into exactly this box.
const HEIGHT = 322;
const SCREEN_PADDING = 16;
const DAY = 24 * 60 * 60 * 1000;
const MAX_SCALE = 1.3;
const NOTE_LINE = 18;
// Each fits the title's one line on a 393pt phone.
const TITLE_HINTS: Record<CreateDraft['occasion'], string> = {
  wedding: "e.g. Maya's wedding",
  vacation: 'e.g. Summer in Italy',
  party: "e.g. Leo's birthday",
  milestone: 'e.g. Graduation day',
  baby: "e.g. Noah's first year",
  general: 'e.g. A great weekend',
};

export default function PreviewCard({ draft, errors, onTitle, onNote, onCover, interactive, nodeRef }: {
  draft: CreateDraft;
  errors: FieldErrors;
  onTitle: (title: string) => void;
  onNote: (note: string) => void;
  onCover: () => void;
  /** False draws the same card without inputs or buttons, for transitions. */
  interactive: boolean;
  nodeRef?: NodeRef;
}) {
  const width = useWindowDimensions().width - SCREEN_PADDING * 2;
  const cover = draft.coverUri;
  const error = errors.title ?? errors.note;
  const moment = MOMENTS.find(m => m.key === draft.occasion);
  const MomentIcon = MOMENT_STYLE[draft.occasion].Icon;
  const noteMax = NOTE_LINE * 2 * Math.min(PixelRatio.getFontScale(), MAX_SCALE);
  const muted = cover ? 'rgba(255,255,255,0.7)' : '#888888';

  const chip = draft.surprise ? (
    <View style={[styles.pill, styles.chip, !cover && styles.chipFlat]}>
      <Lock size={13} color="#FFFFFF" strokeWidth={2.2} />
      <Text style={styles.chipText} maxFontSizeMultiplier={MAX_SCALE}>Surprise · nobody peeks</Text>
    </View>
  ) : null;

  const label = (
    <Text
      style={[styles.label, { color: error ? '#FF6961' : cover ? 'rgba(255,255,255,0.75)' : '#888888' }]}
      numberOfLines={2}
      maxFontSizeMultiplier={MAX_SCALE}
      accessibilityLiveRegion="polite"
    >
      {error ?? 'Name'}
    </Text>
  );

  const titleHint = TITLE_HINTS[draft.occasion];
  // Drawn here: iOS now and then lays its own placeholder out too high at this size.
  const titleText = (
    <Text style={[styles.title, !draft.title && styles.titleEmpty]} numberOfLines={1} adjustsFontSizeToFit={!draft.title} maxFontSizeMultiplier={MAX_SCALE}>
      {draft.title || titleHint}
    </Text>
  );
  const titleField = interactive ? (
    <View>
      {draft.title ? null : (
        <View style={styles.titleHint} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {titleText}
        </View>
      )}
      <TextInput
        style={styles.title}
        value={draft.title}
        onChangeText={onTitle}
        selectionColor="#FFFFFF"
        maxLength={100}
        returnKeyType="done"
        maxFontSizeMultiplier={MAX_SCALE}
        accessibilityLabel="Capsule name"
        accessibilityHint={titleHint}
        hitSlop={{ top: 6, bottom: 2 }}
      />
    </View>
  ) : titleText;

  const noteColor = cover ? 'rgba(255,255,255,0.85)' : '#888888';
  const noteField = interactive ? (
    <TextInput
      style={[styles.note, { maxHeight: noteMax }, !cover && styles.noteEmptyState]}
      value={draft.note}
      onChangeText={onNote}
      placeholder="Add a note for everyone (optional)"
      placeholderTextColor={noteColor}
      selectionColor="#FFFFFF"
      maxLength={500}
      multiline
      maxFontSizeMultiplier={MAX_SCALE}
      accessibilityLabel="Note for everyone, optional"
      hitSlop={{ top: 4, bottom: 22 }}
    />
  ) : (
    <Text style={[styles.note, !draft.note && { color: noteColor }]} numberOfLines={2} maxFontSizeMultiplier={MAX_SCALE}>
      {draft.note || 'Add a note for everyone (optional)'}
    </Text>
  );

  const countdown = <Countdown mode={draft.unlockMode} target={draft.unlockAt} muted={muted} />;

  return (
    <View ref={nodeRef} collapsable={false} style={[styles.card, { width }, !cover && styles.cardEmpty]}>
      {cover ? (
        <>
          <View style={StyleSheet.absoluteFill}>
            <HeroImage
              look={{ colors: ['#161616', '#161616'], icon: 'lock', cover: { url: cover } }}
              width={width}
              height={HEIGHT}
              fade={false}
            />
          </View>
          <LinearGradient
            colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0.1)', 'rgba(0,0,0,0.85)']}
            locations={[0, 0.3, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.pill, styles.occasion]}>
            <MomentIcon size={14} color="#FFFFFF" />
            <Text style={styles.pillText} maxFontSizeMultiplier={MAX_SCALE}>{moment?.label}</Text>
          </View>
          <PressableScale
            style={[styles.pill, styles.change]}
            onPress={onCover}
            disabled={!interactive}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Change cover photo"
          >
            <ImageIcon size={14} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.pillText} maxFontSizeMultiplier={MAX_SCALE}>Change</Text>
          </PressableScale>
          {/* Anchored to the bottom, so a second line of note lifts the name instead of covering the countdown. */}
          <View style={styles.stack} pointerEvents="box-none">
            {label}
            <View style={styles.titleGap}>{titleField}</View>
            <View style={styles.noteGap}>{noteField}</View>
            <View style={styles.countGap}>{countdown}</View>
            {chip ? <View style={styles.chipGap}>{chip}</View> : null}
          </View>
        </>
      ) : (
        <View style={styles.empty}>
          {/* Gives up height first when large text needs it. */}
          <Pressable
            style={styles.slot}
            onPress={onCover}
            disabled={!interactive}
            accessibilityRole="button"
            accessibilityLabel="Add a cover photo, optional"
          >
            <View style={styles.slotIcon}><ImageIcon size={20} color="#FFFFFF" strokeWidth={2} /></View>
            <View style={styles.slotText}>
              <Text style={styles.slotTitle} maxFontSizeMultiplier={MAX_SCALE}>Add a cover photo</Text>
              <Text style={styles.slotSub} maxFontSizeMultiplier={MAX_SCALE}>Optional · shows on everyone’s home screen</Text>
            </View>
          </Pressable>
          <View style={styles.nameRow}>
            <View style={styles.flex}>{label}</View>
            {!error && chip}
          </View>
          <View style={styles.titleGapEmpty}>{titleField}</View>
          <View style={styles.noteGap}>{noteField}</View>
          <View style={styles.countGapEmpty}>{countdown}</View>
        </View>
      )}
    </View>
  );
}

/** Ticks on its own, so a passing second never re-renders the inputs. */
function Countdown({ mode, target, muted }: { mode: CreateDraft['unlockMode']; target: Date; muted: string }) {
  const [tick, setTick] = useState(0);
  const at = target.getTime();
  const counting = mode !== 'proximity';

  useEffect(() => {
    const left = at - Date.now();
    if (!counting || left <= 0) return;
    const id = setTimeout(() => setTick(t => t + 1), (left % (left < DAY ? 1000 : 60_000)) + 20);
    return () => clearTimeout(id);
  }, [at, counting, tick]);

  if (!counting) {
    return (
      <View style={styles.countdown}>
        <Text style={styles.together} numberOfLines={2} maxFontSizeMultiplier={MAX_SCALE}>Opens when you’re together</Text>
      </View>
    );
  }
  const units = heroUnits(target.toISOString(), Date.now());
  return (
    <View style={styles.countdown}>
      <Text style={[styles.eyebrow, { color: muted }]} maxFontSizeMultiplier={1.2}>OPENS IN</Text>
      {units.length ? (
        <View style={styles.units}>
          {units.map((u, i) => (
            <View key={i} style={styles.unit}>
              <RollingText text={u.value} style={styles.digits} distance={36} maxFontSizeMultiplier={1.2} />
              <Text style={[styles.unitLabel, { color: muted }]} maxFontSizeMultiplier={1.2}>{u.unit}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.together} maxFontSizeMultiplier={1.2}>That time has passed</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { height: HEIGHT, borderRadius: 26, overflow: 'hidden', backgroundColor: '#161616' },
  cardEmpty: { borderWidth: 1, borderColor: '#2A2A2A' },
  flex: { flex: 1 },

  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999,
    paddingLeft: 10, paddingRight: 12, paddingVertical: 7, backgroundColor: 'rgba(0,0,0,0.45)',
  },
  pillText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  occasion: { position: 'absolute', top: 16, left: 16 },
  change: { position: 'absolute', top: 16, right: 16 },
  chip: { alignSelf: 'flex-start', paddingVertical: 6 },
  chipFlat: { backgroundColor: '#262626' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },

  stack: { position: 'absolute', left: 20, right: 20, bottom: 20 },
  // Inside the 1pt border, so text lands on the same x as with a cover.
  empty: { flex: 1, paddingTop: 11, paddingHorizontal: 19 },
  slot: {
    height: 104, flexShrink: 1, marginHorizontal: -8, borderRadius: 18, overflow: 'hidden',
    borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#4A4A4A', backgroundColor: '#1F1F1F',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 8,
  },
  slotIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center' },
  slotText: { flexShrink: 1, gap: 2 },
  slotTitle: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  slotSub: { fontSize: 12, fontWeight: '500', color: '#888888' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 27, marginTop: 12 },

  label: { fontSize: 13, fontWeight: '600' },
  titleGap: { marginTop: 2 },
  titleGapEmpty: { marginTop: 3 },
  title: { minHeight: 36, padding: 0, fontSize: 30, fontWeight: '800', letterSpacing: -0.6, color: '#FFFFFF' },
  titleHint: { ...StyleSheet.absoluteFillObject, justifyContent: 'center' },
  titleEmpty: { color: 'rgba(255,255,255,0.35)' },
  noteGap: { marginTop: 6 },
  note: {
    minHeight: NOTE_LINE, padding: 0, paddingTop: 0, paddingBottom: 0,
    fontSize: 15, lineHeight: NOTE_LINE, fontWeight: '500', color: 'rgba(255,255,255,0.85)',
  },
  noteEmptyState: { color: '#FFFFFF' },
  countGap: { marginTop: 16 },
  countGapEmpty: { marginTop: 18 },
  chipGap: { marginTop: 8 },

  countdown: { minHeight: 63, justifyContent: 'center' },
  eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 1.44 },
  units: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 },
  unit: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  digits: { fontSize: 40, fontWeight: '900', letterSpacing: -1.6, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  unitLabel: { fontSize: 13, fontWeight: '700', paddingBottom: 7 },
  together: { fontSize: 20, fontWeight: '800', color: '#FFFFFF' },
});
