import React, { useRef } from 'react';
import { Animated, View, Text, FlatList, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle } from 'react-native-svg';
import { Image } from 'expo-image';
import PressableScale from '../PressableScale';
import type { MorphOrigin } from '../CapsuleMorph';
import { useEntrance } from '../../lib/motion';
import { useTheme } from '../../context/ThemeContext';
import { ringProgress, ringStatus } from '../../lib/homeCapsules';
import type { HomeCapsule, HomeInvite } from '../../lib/homeTypes';
import { Lock, Mail, Users } from './HomeIcons';
import ProgressArc from './ProgressArc';
import { LockOpen } from '../PeopleIcons';

const SIZE = 76;
const STROKE = 3.8;
const R = (SIZE - STROKE) / 2;

type Item = { key: string; invite: HomeInvite } | { key: string; capsule: HomeCapsule };

function Ring({ color }: { color: string }) {
  return (
    <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
      <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={color} strokeWidth={STROKE} fill="none" />
    </Svg>
  );
}

function RingItem({ index, enter, title, status, statusColor, label, onPress, onLongPress, picture, children }: {
  index: number;
  enter: boolean;
  title: string;
  status: string;
  statusColor: string;
  label: string;
  /** Gets the round face, which the capsule's screen grows out of. */
  onPress: (face: View | null, shown: Animated.Value) => void;
  onLongPress?: (face: View | null, shown: Animated.Value) => void;
  picture?: React.ReactNode;
  children: React.ReactNode;
}) {
  const face = useRef<View>(null);
  const shown = useRef(new Animated.Value(1)).current;
  const entrance = useEntrance(index, { y: 0, scale: 0.5, enabled: enter });
  return (
    <Animated.View style={entrance}>
    <PressableScale
      style={styles.item}
      scaleTo={0.9}
      onPress={() => onPress(face.current, shown)}
      onLongPress={onLongPress && (() => onLongPress(face.current, shown))}
      delayLongPress={400}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.ring}>
        {children}
        <Animated.View ref={face} collapsable={false} pointerEvents="none" style={[styles.faceArea, { opacity: shown }]}>{picture}</Animated.View>
      </View>
      <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={1.2}>{title}</Text>
      <Text style={[styles.status, { color: statusColor }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{status}</Text>
    </PressableScale>
    </Animated.View>
  );
}

export default function StatusTray({ invites, capsules, now, onPressInvite, onPressCapsule, onLongPressCapsule, enter }: {
  /** Pop the rings in on mount. */
  enter: boolean;
  invites: HomeInvite[];
  capsules: HomeCapsule[];
  now: number;
  onPressInvite: (capsuleId: string) => void;
  onPressCapsule: (capsuleId: string, origin: MorphOrigin) => void;
  onLongPressCapsule: (capsuleId: string, origin: MorphOrigin) => void;
}) {
  const { accentColor } = useTheme();
  const data: Item[] = [
    ...invites.map(invite => ({ key: `invite-${invite.capsuleId}`, invite })),
    ...capsules.map(capsule => ({ key: capsule.id, capsule })),
  ];
  if (data.length === 0) return null;

  function renderItem({ item, index }: { item: Item; index: number }) {
    if ('invite' in item) {
      const { invite } = item;
      const first = invite.ownerName.trim().split(/\s+/)[0];
      const title = first ? `${first}’s invite` : 'Invite';
      return (
        <RingItem
          index={index}
          enter={enter}
          title={title}
          status="Join"
          statusColor={accentColor}
          label={`${title} to ${invite.title}, Join`}
          onPress={() => onPressInvite(invite.capsuleId)}
        >
          <Svg width={SIZE} height={SIZE}>
            <Circle cx={38} cy={38} r={33} fill="#1A1A1A" stroke={accentColor} strokeWidth={2} strokeDasharray={[5.2, 3.44]} />
          </Svg>
          <View style={styles.inviteGlyph}><Mail size={22} color={accentColor} strokeWidth={2.2} /></View>
          <View style={styles.dot} />
        </RingItem>
      );
    }

    const c = item.capsule;
    const { label, urgent } = ringStatus(c, now);
    const statusColor = c.phase === 'opened' ? '#30D158' : urgent ? accentColor : '#888888';
    const locked = c.phase !== 'opened';
    const origin = (face: View | null, shown: Animated.Value): MorphOrigin => ({
      node: face, shown, radius: 32, colors: c.palette.tile, cover: c.cover,
      icon: !locked ? 'opened' : c.phase === 'together' ? 'together' : 'lock',
      glyph: locked || !c.cover ? 22 : undefined, scrim: locked,
    });
    return (
      <RingItem
        index={index}
        enter={enter}
        title={c.title}
        status={label}
        statusColor={statusColor}
        label={`${c.title}, ${label}`}
        onPress={(face, shown) => onPressCapsule(c.id, origin(face, shown))}
        onLongPress={(face, shown) => onLongPressCapsule(c.id, origin(face, shown))}
        picture={(
          <LinearGradient colors={c.palette.tile} start={{ x: 0.2, y: 0.1 }} end={{ x: 0.8, y: 0.9 }} style={styles.face}>
            {c.cover ? (
              <Image
                source={{ uri: c.cover.url, cacheKey: c.cover.cacheKey }}
                style={styles.cover}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={220}
                recyclingKey={c.cover.cacheKey}
              />
            ) : null}
            {locked && c.cover ? <View style={styles.scrim} /> : null}
            {!locked ? (c.cover ? null : <LockOpen size={22} strokeWidth={2.2} />)
              : c.phase === 'together' ? <Users size={22} strokeWidth={2.2} />
              : <Lock size={22} strokeWidth={2.2} />}
          </LinearGradient>
        )}
      >
        {c.phase === 'opened' ? <Ring color="#30D158" />
          : c.phase === 'together' ? <Ring color="#555555" />
          : (
            <>
              <Ring color="#2A2A2A" />
              <ProgressArc size={SIZE} stroke={STROKE} color={accentColor} progress={ringProgress(c, now)} delay={150 + Math.min(index, 7) * 45} />
            </>
          )}
      </RingItem>
    );
  }

  return (
    <FlatList
      horizontal
      data={data}
      extraData={now}
      keyExtractor={item => item.key}
      renderItem={renderItem}
      showsHorizontalScrollIndicator={false}
      style={styles.list}
      contentContainerStyle={styles.content}
    />
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 0 },
  content: { paddingHorizontal: 11, gap: 4 },
  // Wider than the ring so names fit; the rings stay 90pt apart, the first at 16.
  item: { width: 86, alignItems: 'center', gap: 6 },
  ring: { width: SIZE, height: SIZE },
  face: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  faceArea: { position: 'absolute', top: 6, left: 6, width: 64, height: 64 },
  cover: { position: 'absolute', top: 0, left: 0, width: 64, height: 64, borderRadius: 32 },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)' },
  inviteGlyph: { position: 'absolute', top: 27, left: 27 },
  dot: { position: 'absolute', top: 2, left: 58, width: 16, height: 16, borderRadius: 8, backgroundColor: '#FF3B30', borderWidth: 3, borderColor: '#0A0A0A' },
  title: { alignSelf: 'stretch', textAlign: 'center', fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  status: { alignSelf: 'stretch', textAlign: 'center', fontSize: 11, fontWeight: '700' },
});
