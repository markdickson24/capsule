import React, { useRef } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useEntrance, useReorderSlide } from '../../lib/motion';
import PressableScale from '../PressableScale';
import type { MorphOrigin } from '../CapsuleMorph';
import { rowSubtitle } from '../../lib/homeCapsules';
import type { HomeCapsule } from '../../lib/homeTypes';
import AvatarStack from './AvatarStack';
import { Lock, Users } from './HomeIcons';

/** Space HomeScreen leaves under each row. */
export const ROW_GAP = 10;

function CapsuleRow({ capsule, now, onPress, onLongPress, index, enter, innerRef }: {
  capsule: HomeCapsule;
  now: number;
  onPress: (capsuleId: string, origin: MorphOrigin) => void;
  onLongPress: (capsuleId: string, origin: MorphOrigin) => void;
  index: number;
  /** Spring in on mount; false for rows mounted by scrolling. */
  enter: boolean;
  innerRef?: (node: any) => void;
}) {
  const { accentColor } = useTheme();
  const entrance = useEntrance(index + 2, { enabled: enter });
  const height = useRef(0);
  const tile = useRef<View>(null);
  const shown = useRef(new Animated.Value(1)).current;
  const icon = capsule.phase === 'opened' ? 'opened' : capsule.phase === 'together' ? 'together' : 'lock';
  const slide = useReorderSlide(index, height.current ? height.current + ROW_GAP : 0);
  const subtitle = rowSubtitle(capsule, now);
  const count = capsule.members.length;
  const label = [
    capsule.title,
    capsule.ownerIsPro ? 'Pro' : null,
    subtitle,
    `${count} ${count === 1 ? 'member' : 'members'}`,
  ].filter(Boolean).join(', ');

  const locked = capsule.phase !== 'opened';
  // The capsule's screen grows out of the tile.
  const origin = (): MorphOrigin => ({
    node: tile.current, radius: 12, colors: capsule.palette.tile, icon, cover: capsule.cover,
    glyph: locked || !capsule.cover ? 20 : undefined, scrim: locked, shown,
  });

  return (
    <Animated.View
      ref={innerRef}
      collapsable={false}
      onLayout={e => { height.current = e.nativeEvent.layout.height; }}
      style={{ opacity: entrance.opacity, transform: [{ translateY: slide }, ...entrance.transform] }}
    >
      <PressableScale
        scaleTo={0.97}
        style={styles.row}
        onPress={() => onPress(capsule.id, origin())}
        onLongPress={() => onLongPress(capsule.id, origin())}
        delayLongPress={400}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Animated.View ref={tile} collapsable={false} style={{ opacity: shown }}>
        <LinearGradient colors={capsule.palette.tile} start={{ x: 0.2, y: 0.1 }} end={{ x: 0.8, y: 0.9 }} style={styles.tile}>
          {capsule.cover ? (
            <Image
              source={{ uri: capsule.cover.url, cacheKey: capsule.cover.cacheKey }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={220}
              recyclingKey={capsule.cover.cacheKey}
            />
          ) : null}
          {/* A locked capsule keeps its glyph on top of its cover. */}
          {locked && capsule.cover ? <View style={styles.scrim} /> : null}
          {!locked ? (capsule.cover ? null : <Ionicons name="lock-open-outline" size={20} color="#FFFFFF" />)
            : capsule.phase === 'together' ? <Users size={20} strokeWidth={2.2} />
            : <Lock size={20} strokeWidth={2.2} />}
        </LinearGradient>
        </Animated.View>
        <View style={styles.text}>
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.3}>{capsule.title}</Text>
            {capsule.ownerIsPro && <Ionicons name="sparkles" size={13} color={accentColor} />}
          </View>
          <Text style={styles.subtitle} numberOfLines={1} maxFontSizeMultiplier={1.3}>{subtitle}</Text>
        </View>
        <AvatarStack members={capsule.members} size={24} max={3} />
      </PressableScale>
    </Animated.View>
  );
}

export default React.memo(CapsuleRow);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingTop: 10, paddingBottom: 10, paddingLeft: 10, paddingRight: 14,
    backgroundColor: '#1A1A1A', borderRadius: 16, borderWidth: 1, borderColor: '#2A2A2A',
  },
  tile: { width: 56, height: 56, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)' },
  text: { flex: 1, minWidth: 0, gap: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  title: { flexShrink: 1, fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  subtitle: { fontSize: 13, fontWeight: '600', color: '#888888' },
});
