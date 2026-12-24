import React, { useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import CapsuleCover from '../CapsuleCover';
import PressableScale from '../PressableScale';
import type { MorphOrigin } from '../CapsuleMorph';
import { useNow } from '../home/useNow';
import { ImageIcon, Lock } from '../capsule/CapsuleIcons';
import { heroUnits, paletteFor } from '../../lib/homeCapsules';
import { dayAndTime } from '../../lib/capsuleScreen';
import { capsulePhase, TimelineCapsule } from '../../lib/groupTimeline';
import { opensLine, waitingLabel } from '../../lib/groupWeek';
import type { SignedCover } from '../../lib/capsuleCover';

const DAY_MS = 24 * 60 * 60 * 1000;

type Props = {
  capsule: TimelineCapsule;
  /** The title as this page shows it. */
  name: string;
  cover?: SignedCover;
  onPress: (origin: MorphOrigin) => void;
};

/** The time to `target`, ticking by the second only in the last day. */
function useCountdown(target: number) {
  const [underADay, setUnderADay] = useState(() => target - Date.now() < DAY_MS);
  // Aligned so it flips on time.
  const now = useNow(underADay ? 1000 : 60_000, target);
  if (!underADay && target - now < DAY_MS) setUnderADay(true);
  return now;
}

function Units({ units }: { units: ReturnType<typeof heroUnits> }) {
  return (
    <>
      {units.map((u, i) => (
        <View key={i} style={[styles.pair, i > 0 && styles.pairGap]}>
          <Text style={styles.number} maxFontSizeMultiplier={1}>{u.value}</Text>
          <Text style={styles.unit} maxFontSizeMultiplier={1}>{u.unit}</Text>
        </View>
      ))}
    </>
  );
}

/** The scheduled capsule taking photos now. Its photos are never shown here. */
export function CollectingCard({ capsule, title, waiting, onPress }: {
  capsule: TimelineCapsule;
  /** "This week". */
  title: string;
  /** Null until known. */
  waiting: number | null;
  onPress: (origin: MorphOrigin) => void;
}) {
  const now = useCountdown(new Date(capsule.unlock_at).getTime());
  const units = heroUnits(capsule.unlock_at, now);
  const opens = opensLine(capsule.unlock_at, now);
  const count = waiting === null ? null : waitingLabel(waiting);
  return (
    <Card
      capsule={capsule}
      onPress={onPress}
      style={styles.collecting}
      radius={20}
      icon="lock"
      label={[title, 'locked', opens, count].filter(Boolean).join(', ')}
      shade={null}
    >
      <View style={styles.collectingBody}>
        <Text style={styles.collectingTitle} numberOfLines={1} maxFontSizeMultiplier={1.2}>{title}</Text>
        <View style={styles.collectingCount}><Units units={units} /></View>
        <Text style={styles.collectingDate} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>{opens}</Text>
        {count && (
          <View style={styles.pill}>
            <ImageIcon size={14} color="#FFFFFF" />
            <Text style={styles.pillText} maxFontSizeMultiplier={1.2}>{count}</Text>
          </View>
        )}
      </View>
      <View style={styles.collectingLock}><Lock size={20} color="#FFFFFF" /></View>
    </Card>
  );
}

/** A locked or not-yet-started capsule, counting down. */
export function LockedCard({ capsule, name, cover, onPress }: Props) {
  const proximity = capsule.unlock_mode === 'proximity';
  const starting = !!capsule.contribution_start_at && new Date(capsule.contribution_start_at).getTime() > Date.now();
  const target = new Date(starting ? capsule.contribution_start_at! : capsule.unlock_at).getTime();
  const now = useCountdown(target);

  const phase = capsulePhase(capsule, now);
  const notStarted = phase === 'notStarted';
  const together = phase === 'together';
  const units = together ? [] : heroUnits(new Date(target).toISOString(), now);
  const headline = together ? 'Opens when you’re all together' : units.length === 0 ? 'Unlocking…' : null;
  const date = notStarted ? `Starts ${dayAndTime(capsule.contribution_start_at!, now)}`
    : proximity ? null
    : `Opens ${dayAndTime(capsule.unlock_at, now)}${capsule.unlock_mode === 'both' ? ', once everyone is together' : ''}`;
  const when = !together && !notStarted && units.length === 0 ? 'Unlocking' : date ?? headline!;
  const label = `${name}, ${notStarted ? 'not started yet' : 'locked'}, ${when.charAt(0).toLowerCase()}${when.slice(1)}`;

  return (
    <Card
      capsule={capsule}
      cover={cover}
      onPress={onPress}
      style={styles.locked}
      radius={20}
      icon={together ? 'together' : 'lock'}
      label={label}
      shade={cover ? <LinearGradient colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0.72)']} style={StyleSheet.absoluteFill} /> : null}
    >
      <Text style={styles.lockedTitle} numberOfLines={1} maxFontSizeMultiplier={1.2}>{name}</Text>
      <View style={styles.countdown}>
        {headline ? (
          <Text style={styles.headline} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>{headline}</Text>
        ) : (
          <Units units={units} />
        )}
      </View>
      {date && <Text style={styles.date} numberOfLines={2} maxFontSizeMultiplier={1.2}>{date}</Text>}
      <View style={styles.lock}><Lock size={20} color="#FFFFFF" /></View>
    </Card>
  );
}

export function OpenedCard({ capsule, name, cover, onPress, label }: Props & { label: string }) {
  return (
    <Card
      capsule={capsule}
      cover={cover}
      onPress={onPress}
      style={styles.opened}
      radius={18}
      icon="opened"
      label={`${name}, ${label.toLowerCase()}`}
      shade={<LinearGradient colors={['rgba(10,10,10,0)', 'rgba(10,10,10,0.92)']} style={styles.openedFade} />}
    >
      <Text style={styles.openedTitle} numberOfLines={1} maxFontSizeMultiplier={1.2}>{name}</Text>
    </Card>
  );
}

function Card({ capsule, cover, onPress, style, radius, icon, label, shade, children }: {
  capsule: TimelineCapsule;
  cover?: SignedCover;
  onPress: (origin: MorphOrigin) => void;
  style: object;
  radius: number;
  icon: MorphOrigin['icon'];
  label: string;
  shade: React.ReactNode;
  children: React.ReactNode;
}) {
  const card = useRef<any>(null);
  const shown = useRef(new Animated.Value(1)).current;
  const colors = paletteFor(capsule.id).hero;
  const content = <View style={StyleSheet.absoluteFill}>{children}</View>;
  // The shade and text travel with the picture as it grows into the capsule screen.
  const open = () => onPress({
    node: card.current, radius, colors, cover, icon, shown, pushed: true,
    veil: (
      <>
        {!cover && <LinearGradient colors={colors} start={{ x: 0.2, y: 0.1 }} end={{ x: 0.8, y: 0.9 }} style={StyleSheet.absoluteFill} />}
        {shade}
      </>
    ),
    face: content,
  });
  return (
    <PressableScale ref={card} shown={shown} scaleTo={0.98} onPress={open} accessibilityRole="button" accessibilityLabel={label}>
      <CapsuleCover capsuleId={capsule.id} cover={cover} palette="hero" style={[style, { borderRadius: radius }]}>
        {shade}
        {content}
      </CapsuleCover>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  collecting: { height: 172 },
  collectingBody: { flex: 1, padding: 16, justifyContent: 'space-between', alignItems: 'flex-start' },
  collectingTitle: { fontSize: 17, fontWeight: '700', color: '#FFFFFF', paddingRight: 32 },
  collectingCount: { flexDirection: 'row', alignItems: 'center', height: 44 },
  collectingDate: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  collectingLock: { position: 'absolute', right: 16, top: 16 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, borderRadius: 15,
    paddingHorizontal: 12, backgroundColor: 'rgba(0,0,0,0.28)',
  },
  pillText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  locked: { height: 150 },
  lockedTitle: { position: 'absolute', left: 16, right: 16, top: 14, fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  countdown: { position: 'absolute', left: 16, right: 16, top: 48, height: 46, flexDirection: 'row', alignItems: 'center' },
  pair: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  pairGap: { marginLeft: 12 },
  number: { fontSize: 36, fontWeight: '900', letterSpacing: -1.08, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  unit: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.75)' },
  headline: { flex: 1, fontSize: 20, fontWeight: '800', color: '#FFFFFF' },
  date: { position: 'absolute', left: 16, right: 48, bottom: 18, fontSize: 13, fontWeight: '500', color: 'rgba(255,255,255,0.8)' },
  lock: { position: 'absolute', right: 16, bottom: 16 },
  opened: { height: 132 },
  openedFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 92 },
  openedTitle: { position: 'absolute', left: 14, right: 14, bottom: 14, fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
});
