import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import PersonAvatar from '../profile/PersonAvatar';
import { Trophy } from './CapsuleIcons';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import type { AwardsMember, AwardsPhoto } from './AwardsSheet';

export function Avatar({ member, size, fontSize, style }: {
  member: AwardsMember | null; size: number; fontSize: number; style?: StyleProp<ViewStyle>;
}) {
  if (member) {
    return <PersonAvatar id={member.id} name={member.name} url={member.avatarUrl} size={size} fontSize={fontSize} style={style} />;
  }
  return (
    <View style={[styles.center, { width: size, height: size, borderRadius: size / 2, backgroundColor: '#2A2A2A' }, style]}>
      <Text style={{ color: '#FFFFFF', fontSize, fontWeight: '700' }} maxFontSizeMultiplier={1}>?</Text>
    </View>
  );
}

/** The grid's own thumbnail and cache entry (`cacheKey` belongs to `thumbUrl`). */
export function thumbSource(p: AwardsPhoto) {
  const uri = p.thumbUrl || (p.isVideo ? '' : p.url);
  return uri ? { uri, cacheKey: p.cacheKey } : null;
}

/** Full-size photo, under the viewer's key (the bare storage path). A video only has its thumbnail. */
export function fullSource(p: AwardsPhoto) {
  if (p.isVideo || !p.url) return thumbSource(p);
  return { uri: p.url, cacheKey: p.cacheKey.replace(/:(thumb|full)$/, '') };
}

export function Thumb({ photo, size, style }: { photo: AwardsPhoto | null; size: number; style?: StyleProp<ViewStyle> }) {
  const source = photo && thumbSource(photo);
  return (
    <View style={[{ width: size, height: size, borderRadius: 12, overflow: 'hidden', backgroundColor: '#2A2A2A' }, style]}>
      {source ? <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
    </View>
  );
}

export function TrophyCircle({ size = 56, iconSize = 24, color = '#FFFFFF' }: { size?: number; iconSize?: number; color?: string }) {
  return (
    <View style={[styles.center, { width: size, height: size, borderRadius: size / 2, backgroundColor: '#2A2A2A' }]}>
      <Trophy size={iconSize} color={color} />
    </View>
  );
}

export function Empty({ lead, title, body }: { lead?: React.ReactNode; title: string; body?: string }) {
  return (
    <View style={styles.empty}>
      {lead ?? <TrophyCircle size={88} iconSize={38} />}
      <Text style={styles.emptyTitle} maxFontSizeMultiplier={1.3}>{title}</Text>
      {body ? <Text style={styles.emptyBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>{body}</Text> : null}
    </View>
  );
}

export const Divider = () => <View style={styles.divider} />;

export const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  empty: { alignItems: 'center', gap: 14, paddingTop: 36, paddingBottom: 44 },
  emptyTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '800', textAlign: 'center' },
  emptyBody: { color: '#888888', fontSize: 14, fontWeight: '500', textAlign: 'center' },
  divider: { height: 1, backgroundColor: '#2A2A2A' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1, gap: 3 },
  title: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  sub: { color: '#888888', fontSize: 13, fontWeight: '500' },
  error: { color: '#FF3B30', fontSize: 13, textAlign: 'center' },
});
