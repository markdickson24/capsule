import React, { useEffect, useState } from 'react';
import { PixelRatio, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import CapsuleCover from '../CapsuleCover';
import RollingText from '../RollingText';
import { Lock } from '../capsule/CapsuleIcons';
import { heroUnits } from '../../lib/homeCapsules';
import type { SignedCover } from '../../lib/capsuleCover';
import type { UnlockMode } from '../../types/database';

export const CARD_HEIGHT = 322;
const DAY = 24 * 60 * 60 * 1000;
const MAX_SCALE = 1.3;
const NOTE_LINE = 18;

/** The capsule as members see it, with its name and note typed straight onto it. */
export default function EditCard({ capsuleId, cover, title, note, onTitle, onNote, mode, unlockAt, surprise, error }: {
  capsuleId: string;
  cover?: SignedCover;
  title: string;
  note: string;
  onTitle: (title: string) => void;
  onNote: (note: string) => void;
  mode: UnlockMode;
  unlockAt: Date;
  surprise: boolean;
  error?: string;
}) {
  const noteMax = NOTE_LINE * 2 * Math.min(PixelRatio.getFontScale(), MAX_SCALE);
  return (
    <CapsuleCover capsuleId={capsuleId} cover={cover} palette="hero" style={styles.card}>
      <LinearGradient
        colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0.1)', 'rgba(0,0,0,0.85)']}
        locations={[0, 0.3, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {/* Anchored to the bottom, so a second line of note lifts the name. */}
      <View style={styles.stack}>
        <Text style={[styles.label, !!error && styles.error]} numberOfLines={2} maxFontSizeMultiplier={MAX_SCALE} accessibilityLiveRegion="polite">
          {error ?? 'Name'}
        </Text>
        <View style={styles.titleGap}>
          {/* Drawn here: iOS now and then lays its own placeholder out too high at this size. */}
          {title ? null : (
            <View style={styles.hint} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text style={[styles.title, styles.hintText]} numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>Capsule name</Text>
            </View>
          )}
          <TextInput
            style={styles.title}
            value={title}
            onChangeText={onTitle}
            selectionColor="#FFFFFF"
            maxLength={100}
            returnKeyType="done"
            maxFontSizeMultiplier={MAX_SCALE}
            accessibilityLabel="Capsule name"
            hitSlop={{ top: 10, bottom: 2 }}
          />
        </View>
        <TextInput
          style={[styles.note, { maxHeight: noteMax }]}
          value={note}
          onChangeText={onNote}
          placeholder="Add a note for everyone (optional)"
          placeholderTextColor="rgba(255,255,255,0.85)"
          selectionColor="#FFFFFF"
          maxLength={500}
          multiline
          maxFontSizeMultiplier={MAX_SCALE}
          accessibilityLabel="Note for everyone, optional"
          hitSlop={{ top: 2, bottom: 24 }}
        />
        <Countdown mode={mode} target={unlockAt} />
        {surprise ? (
          <View style={styles.chip}>
            <Lock size={13} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.chipText} maxFontSizeMultiplier={MAX_SCALE}>Surprise · nobody peeks</Text>
          </View>
        ) : null}
      </View>
    </CapsuleCover>
  );
}

/** Ticks on its own, so a passing second never re-renders the inputs. */
function Countdown({ mode, target }: { mode: UnlockMode; target: Date }) {
  const [tick, setTick] = useState(0);
  const at = target.getTime();
  const together = mode === 'proximity';

  useEffect(() => {
    const left = at - Date.now();
    if (together || left <= 0) return;
    const id = setTimeout(() => setTick(t => t + 1), (left % (left < DAY ? 1000 : 60_000)) + 20);
    return () => clearTimeout(id);
  }, [at, together, tick]);

  const units = together ? [] : heroUnits(target.toISOString(), Date.now());
  return (
    <View style={styles.countdown}>
      {together || units.length ? (
        <Text style={styles.eyebrow} maxFontSizeMultiplier={1.2}>{together ? 'OPENS WHEN' : 'OPENS IN'}</Text>
      ) : null}
      {units.length ? (
        <View style={styles.units}>
          {units.map((u, i) => (
            <View key={i} style={styles.unit}>
              <RollingText text={u.value} style={styles.digits} distance={30} maxFontSizeMultiplier={1.2} />
              <Text style={styles.unitLabel} maxFontSizeMultiplier={1.2}>{u.unit}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.phrase} maxFontSizeMultiplier={1.2}>{together ? 'You’re all together' : 'Opening…'}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { height: CARD_HEIGHT, borderRadius: 26 },
  stack: { position: 'absolute', left: 20, right: 20, bottom: 18 },
  label: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.75)' },
  error: { color: '#FF6961' },
  titleGap: { marginTop: 2 },
  title: { minHeight: 32, padding: 0, fontSize: 26, fontWeight: '800', letterSpacing: -0.5, color: '#FFFFFF' },
  hint: { ...StyleSheet.absoluteFillObject, justifyContent: 'center' },
  hintText: { color: 'rgba(255,255,255,0.35)' },
  note: {
    marginTop: 4, minHeight: NOTE_LINE, padding: 0, paddingTop: 0, paddingBottom: 0,
    fontSize: 15, lineHeight: NOTE_LINE, fontWeight: '500', color: 'rgba(255,255,255,0.85)',
  },
  countdown: { minHeight: 55, justifyContent: 'center', marginTop: 12 },
  eyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 1.1, color: 'rgba(255,255,255,0.7)' },
  units: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 },
  unit: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  digits: { fontSize: 32, fontWeight: '900', letterSpacing: -1, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  unitLabel: { fontSize: 13, fontWeight: '500', color: 'rgba(255,255,255,0.7)', paddingBottom: 6 },
  phrase: { fontSize: 20, fontWeight: '800', color: '#FFFFFF' },
  chip: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginTop: 8,
    borderRadius: 999, paddingLeft: 10, paddingRight: 12, paddingVertical: 6, backgroundColor: 'rgba(0,0,0,0.55)',
  },
  chipText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
});
