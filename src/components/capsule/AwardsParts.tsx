import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { icon } from '../home/HomeIcons';
import PressableScale from '../PressableScale';
import LoadingBrand from '../LoadingBrand';
import { transformAvatarUrl } from '../../lib/avatarUrl';
import { paletteFor } from '../../lib/homeCapsules';
import { Trophy } from './CapsuleIcons';
import type { AwardsMember, AwardsPhoto } from './AwardsSheet';

/** icon/play from the awards frames; not in CapsuleIcons. */
export const Play = icon(13, 1.08333, ['M3.25 1.625L10.8333 6.5L3.25 11.375V1.625Z']);

export function Avatar({ member, size, fontSize, style }: {
  member: AwardsMember | null; size: number; fontSize: number; style?: StyleProp<ViewStyle>;
}) {
  const uri = member && transformAvatarUrl(member.avatarUrl, size);
  return (
    <View style={[
      styles.center,
      { width: size, height: size, borderRadius: size / 2, backgroundColor: member ? paletteFor(member.id).hero[0] : '#2A2A2A' },
      style,
    ]}>
      {uri ? (
        <Image source={uri} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <Text style={{ color: '#FFFFFF', fontSize, fontWeight: '700' }} maxFontSizeMultiplier={1}>
          {(member?.name || '?').slice(0, 1).toUpperCase()}
        </Text>
      )}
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

/** The sheet's full-width 52pt button. */
export function BigButton({ label, onPress, disabled, loading, dark, icon: leading }: {
  label: string; onPress: () => void; disabled?: boolean; loading?: boolean; dark?: boolean; icon?: React.ReactNode;
}) {
  const color = dark ? '#FFFFFF' : '#0A0A0A';
  return (
    <PressableScale
      style={[styles.big, { backgroundColor: dark ? '#2A2A2A' : '#FFFFFF' }, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
    >
      {loading ? <LoadingBrand size="small" color={color} /> : (
        <>
          {leading}
          <Text style={[styles.bigText, { color }]} maxFontSizeMultiplier={1.3}>{label}</Text>
        </>
      )}
    </PressableScale>
  );
}

export function Empty({ lead, title, body }: { lead?: React.ReactNode; title: string; body?: string }) {
  return (
    <View style={styles.empty}>
      {lead ?? <TrophyCircle size={88} iconSize={38} />}
      <Text style={styles.emptyTitle} maxFontSizeMultiplier={1.3}>{title}</Text>
      {body ? <Text style={styles.emptyBody}>{body}</Text> : null}
    </View>
  );
}

export const Divider = () => <View style={styles.divider} />;

export const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  big: { height: 52, borderRadius: 26, paddingHorizontal: 18, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  bigText: { fontSize: 17, fontWeight: '700' },
  disabled: { opacity: 0.5 },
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
