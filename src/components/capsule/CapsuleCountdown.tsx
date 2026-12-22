import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import RollingText from '../RollingText';
import { useTheme } from '../../context/ThemeContext';
import { heroUnits } from '../../lib/homeCapsules';
import { sealedLine, sealProgress } from '../../lib/capsuleScreen';

const DAY = 24 * 60 * 60 * 1000;

/**
 * The locked capsule's numbers, progress bar and "Sealed …" line. It ticks by
 * itself so a second passing never re-renders the screen or its grid.
 */
export default function CapsuleCountdown({ mode, startAt, createdAt, unlockAt, onStarted }: {
  mode: string;
  startAt: string | null;
  createdAt: string | null;
  unlockAt: string;
  /** The start date just passed: uploads are open now. */
  onStarted?: () => void;
}) {
  const { accentColor } = useTheme();
  const [now, setNow] = useState(Date.now);
  const prestart = !!startAt && new Date(startAt).getTime() > now;
  const target = prestart ? startAt : unlockAt;
  // A proximity unlock_at is a placeholder: nothing to count down to.
  const counting = prestart || mode !== 'proximity';

  useEffect(() => {
    if (!counting || !target) return;
    let id: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const left = new Date(target).getTime() - Date.now();
      if (left <= 0) return;
      id = setTimeout(() => { setNow(Date.now()); schedule(); }, left < DAY ? 1000 : Math.min(60_000, left - DAY + 1000));
    };
    setNow(Date.now());
    schedule();
    return () => clearTimeout(id);
  }, [target, counting]);

  const wasPrestart = useRef(prestart);
  useEffect(() => {
    if (wasPrestart.current && !prestart) onStarted?.();
    wasPrestart.current = prestart;
  }, [prestart]);

  const units = counting ? heroUnits(target, now) : [];
  // Keep the last numbers at zero so the block doesn't collapse as it unlocks.
  const lastUnits = useRef(units);
  if (units.length) lastUnits.current = units;
  const shown = units.length ? units : lastUnits.current;
  const progress = sealProgress({ startAt, createdAt, unlockAt, now });

  return (
    <View style={styles.wrap}>
      {counting && (shown.length ? (
        <View style={styles.units}>
          {shown.map((u, i) => (
            <View key={i} style={styles.unit}>
              <RollingText text={u.value} style={styles.value} distance={28} maxFontSizeMultiplier={1.3} />
              <Text style={styles.label} maxFontSizeMultiplier={1.3}>{u.unit}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.value} maxFontSizeMultiplier={1.3}>{prestart ? 'Starting soon' : 'Unlocking soon'}</Text>
      ))}
      {counting && (
        <View style={styles.track}>
          <View style={[styles.fill, { flex: progress, backgroundColor: accentColor }]} />
          <View style={{ flex: 1 - progress }} />
        </View>
      )}
      <Text style={styles.sealed} maxFontSizeMultiplier={1.3}>
        {sealedLine({ mode, startAt, createdAt, unlockAt, now })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6, alignSelf: 'stretch' },
  units: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 },
  unit: { flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  value: { fontSize: 30, fontWeight: '800', color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  label: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.75)', paddingBottom: 5 },
  track: { flexDirection: 'row', height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.2)' },
  fill: { borderRadius: 2 },
  sealed: { fontSize: 12, fontWeight: '500', color: 'rgba(255,255,255,0.7)' },
});
