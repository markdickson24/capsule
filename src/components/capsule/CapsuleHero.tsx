import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import HeroImage, { CapsuleLook } from './HeroImage';
import { Lock, Play } from './CapsuleIcons';
import PressableScale from '../PressableScale';
import { HERO_LOCKED_FADE } from '../../lib/capsuleHero';
import { EASE_OUT, springTo } from '../../lib/motion';

/** 0 → 1 once while `revealing`; already 1 otherwise. */
function useLeave(revealing: boolean) {
  const t = useMemo(() => new Animated.Value(revealing ? 0 : 1), [revealing]);
  useEffect(() => {
    if (revealing) Animated.timing(t, { toValue: 1, duration: 280, easing: EASE_OUT, useNativeDriver: true }).start();
  }, [t]);
  return t;
}

/** The photo behind the top of the screen, darker at the bottom while locked. */
export function HeroBackdrop({ look, width, height, locked, revealing }: {
  look: CapsuleLook;
  width: number;
  height: number;
  locked: boolean;
  revealing: boolean;
}) {
  const t = useLeave(revealing);
  // A card's picture is already there; one that loads later fades in.
  const hadCover = useRef(!!look.cover).current;
  return (
    <View>
      <HeroImage look={look} width={width} height={height} transition={revealing ? 600 : hadCover ? 0 : 250} />
      {(locked || revealing) && (
        <Animated.View
          style={[styles.lockedFade, revealing && { opacity: t.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
          pointerEvents="none"
        >
          <LinearGradient colors={HERO_LOCKED_FADE.colors} locations={HERO_LOCKED_FADE.locations} style={StyleSheet.absoluteFill} />
        </Animated.View>
      )}
    </View>
  );
}

/** Springs in when it mounts during the reveal; simply there otherwise. */
function Arrive({ spring, delay, children }: { spring: boolean; delay: number; children: React.ReactNode }) {
  const t = useMemo(() => new Animated.Value(spring ? 0 : 1), []);
  useEffect(() => { if (spring) springTo(t, 1, 'enter', delay); }, []);
  return (
    <Animated.View
      style={{
        alignItems: 'center',
        opacity: t.interpolate({ inputRange: [0, 0.6], outputRange: [0, 1], extrapolate: 'clamp' }),
        transform: [
          { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
          { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

/**
 * The words over the bottom of the hero. Its container ends 16 above the stats
 * and both blocks are pinned to that edge, so long titles grow upwards.
 */
export function HeroTitle({ opened, revealing, chip, title, countdown, countdownRef, onReplay }: {
  opened: boolean;
  revealing: boolean;
  chip: string;
  title: string;
  /** The locked block's numbers; kept while it leaves. */
  countdown: React.ReactNode;
  countdownRef?: React.Ref<View>;
  /** Adds the Replay chip beside the opened one. */
  onReplay?: () => void;
}) {
  const t = useLeave(revealing);
  // The leaving block keeps the chip it was showing.
  const lockedChip = useRef(chip);
  if (!opened) lockedChip.current = chip;
  return (
    <>
      {(!opened || revealing) && (
        <Animated.View
          key="locked"
          style={[styles.locked, revealing && {
            opacity: t.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
            transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -20] }) }],
          }]}
          pointerEvents={revealing ? 'none' : 'auto'}
          accessibilityElementsHidden={revealing}
        >
          <View ref={countdownRef} collapsable={false} style={styles.lockedInner}>
            <View style={styles.chip}>
              <Lock size={13} color="#FFFFFF" strokeWidth={2} />
              <Text style={styles.chipText} maxFontSizeMultiplier={1.3}>{lockedChip.current}</Text>
            </View>
            <Text style={styles.lockedTitle} numberOfLines={4} maxFontSizeMultiplier={1.3} accessibilityRole="header">{title}</Text>
            {countdown}
          </View>
        </Animated.View>
      )}
      {opened && (
        <View key="opened" style={styles.opened}>
          <Arrive spring={revealing} delay={140}>
            <View style={styles.openedRow}>
              <View style={[styles.chip, styles.openedChip]}>
                <Text style={[styles.chipText, styles.openedChipText]} maxFontSizeMultiplier={1.3}>{chip}</Text>
              </View>
              {onReplay && (
                <PressableScale style={styles.replayTarget} onPress={onReplay} accessibilityRole="button" accessibilityLabel="Replay">
                  <View style={[styles.chip, styles.replayChip]}>
                    <Play size={11} color="#FFFFFF" />
                    <Text style={styles.chipText} maxFontSizeMultiplier={1.3}>Replay</Text>
                  </View>
                </PressableScale>
              )}
            </View>
          </Arrive>
          <Arrive spring={revealing} delay={200}>
            <Text style={styles.openedTitle} numberOfLines={4} maxFontSizeMultiplier={1.3} accessibilityRole="header">{title}</Text>
          </Arrive>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  lockedFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: HERO_LOCKED_FADE.height },
  locked: { position: 'absolute', left: 16, right: 16, bottom: 0 },
  lockedInner: { gap: 6, alignItems: 'flex-start' },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.5)',
  },
  chipText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  openedChip: { backgroundColor: '#30D158' },
  openedChipText: { color: '#0A0A0A' },
  openedRow: { flexDirection: 'row', gap: 8 },
  // A 44pt target around a chip half that. Padding rather than hitSlop, which
  // iOS ignores outside the parent's bounds; the margin keeps the layout.
  replayTarget: { paddingVertical: 9, marginVertical: -9 },
  replayChip: { gap: 5 },
  lockedTitle: { fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
  opened: { position: 'absolute', left: 16, right: 16, bottom: 0, alignItems: 'center', gap: 8 },
  openedTitle: { fontSize: 32, fontWeight: '900', color: '#FFFFFF', textAlign: 'center' },
});
