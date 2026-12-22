import React from 'react';
import { View, Text, TouchableOpacity, FlatList, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle } from 'react-native-svg';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { ringProgress, ringStatus } from '../../lib/homeCapsules';
import type { HomeCapsule, HomeInvite } from '../../lib/homeTypes';
import { Lock, Mail, Users } from './HomeIcons';

const SIZE = 76;
const STROKE = 3.8;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

type Item = { key: string; invite: HomeInvite } | { key: string; capsule: HomeCapsule };

function Ring({ color, progress }: { color: string; progress?: number }) {
  const arc = progress === undefined ? undefined : Math.max(0, Math.min(1, progress));
  return (
    <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
      <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={arc === undefined ? color : '#2A2A2A'} strokeWidth={STROKE} fill="none" />
      {arc !== undefined && arc > 0 && (
        <Circle
          cx={SIZE / 2} cy={SIZE / 2} r={R}
          stroke={color} strokeWidth={STROKE} fill="none"
          strokeDasharray={arc < 1 ? [C * arc, C] : undefined}
          // 0° is 3 o'clock; start the arc at 12.
          rotation={-90} origin={`${SIZE / 2}, ${SIZE / 2}`}
        />
      )}
    </Svg>
  );
}

function RingItem({ title, status, statusColor, label, onPress, onLongPress, children }: {
  title: string;
  status: string;
  statusColor: string;
  label: string;
  onPress: () => void;
  onLongPress?: () => void;
  children: React.ReactNode;
}) {
  return (
    <TouchableOpacity
      style={styles.item}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={400}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.ring}>{children}</View>
      <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.2}>{title}</Text>
      <Text style={[styles.status, { color: statusColor }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{status}</Text>
    </TouchableOpacity>
  );
}

export default function StatusTray({ invites, capsules, now, onPressInvite, onPressCapsule, onLongPressCapsule }: {
  invites: HomeInvite[];
  capsules: HomeCapsule[];
  now: number;
  onPressInvite: (capsuleId: string) => void;
  onPressCapsule: (capsuleId: string) => void;
  onLongPressCapsule: (capsuleId: string) => void;
}) {
  const { accentColor } = useTheme();
  const data: Item[] = [
    ...invites.map(invite => ({ key: `invite-${invite.capsuleId}`, invite })),
    ...capsules.map(capsule => ({ key: capsule.id, capsule })),
  ];
  if (data.length === 0) return null;

  function renderItem({ item }: { item: Item }) {
    if ('invite' in item) {
      const { invite } = item;
      const first = invite.ownerName.trim().split(/\s+/)[0];
      const title = first ? `${first}’s invite` : 'Invite';
      return (
        <RingItem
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
    return (
      <RingItem
        title={c.title}
        status={label}
        statusColor={statusColor}
        label={`${c.title}, ${label}`}
        onPress={() => onPressCapsule(c.id)}
        onLongPress={() => onLongPressCapsule(c.id)}
      >
        {c.phase === 'opened' ? <Ring color="#30D158" />
          : c.phase === 'together' ? <Ring color="#555555" />
          : <Ring color={accentColor} progress={ringProgress(c, now)} />}
        <LinearGradient colors={c.palette.tile} start={{ x: 0.2, y: 0.1 }} end={{ x: 0.8, y: 0.9 }} style={styles.face}>
          {c.phase === 'opened' ? <Ionicons name="lock-open-outline" size={22} color="#FFFFFF" />
            : c.phase === 'together' ? <Users size={22} strokeWidth={2.2} />
            : <Lock size={22} strokeWidth={2.2} />}
          {c.phase === 'opened' && c.cover ? (
            <Image
              source={{ uri: c.cover.url, cacheKey: c.cover.cacheKey }}
              style={styles.cover}
              contentFit="cover"
              cachePolicy="disk"
              recyclingKey={c.cover.cacheKey}
            />
          ) : null}
        </LinearGradient>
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
  content: { paddingHorizontal: 16, gap: 14 },
  item: { width: SIZE, alignItems: 'center', gap: 6 },
  ring: { width: SIZE, height: SIZE },
  face: { position: 'absolute', top: 6, left: 6, width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  cover: { position: 'absolute', top: 0, left: 0, width: 64, height: 64, borderRadius: 32 },
  inviteGlyph: { position: 'absolute', top: 27, left: 27 },
  dot: { position: 'absolute', top: 2, left: 58, width: 16, height: 16, borderRadius: 8, backgroundColor: '#FF3B30', borderWidth: 3, borderColor: '#0A0A0A' },
  title: { alignSelf: 'stretch', textAlign: 'center', fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  status: { alignSelf: 'stretch', textAlign: 'center', fontSize: 11, fontWeight: '700' },
});
