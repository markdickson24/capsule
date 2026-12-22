import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { transformAvatarUrl } from '../../lib/avatarUrl';
import type { HomeMember } from '../../lib/homeTypes';

const COLORS = ['#7B3FE4', '#30D158', '#5AC8FA', '#FF9F0A', '#FF375F', '#5E5CE6'];

export function colorFor(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length];
}

function Avatar({ member, size, ringColor }: { member: HomeMember; size: 24 | 30; ringColor?: string }) {
  // Remember which URL failed, so a new one gets another try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = transformAvatarUrl(member.avatarUrl, size);
  // Array.from keeps a leading emoji's surrogate pair together.
  const initial = (Array.from(member.name.trim())[0] ?? '?').toUpperCase();
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: colorFor(member.id) }, !!ringColor && { borderColor: ringColor }]}>
      <Text style={[styles.initial, { fontSize: size === 30 ? 13 : 10 }]} allowFontScaling={false}>{initial}</Text>
      {url && url !== failedUrl ? (
        <Image
          source={{ uri: url }}
          style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]}
          contentFit="cover"
          cachePolicy="disk"
          onError={() => setFailedUrl(url)}
        />
      ) : null}
    </View>
  );
}

export default function AvatarStack({ members, total, size, max, ringColor }: {
  members: HomeMember[];
  total?: number;
  size: 24 | 30;
  max: number;
  /** Ring around each avatar; match the surface behind the stack. */
  ringColor?: string;
}) {
  const count = total ?? members.length;
  const shown = members.slice(0, max);
  const overflow = count - shown.length;
  if (count <= 0) return null;
  return (
    <View style={styles.row} accessible accessibilityLabel={`${count} ${count === 1 ? 'member' : 'members'}`}>
      {shown.map((m, i) => (
        <View key={m.id} style={i > 0 && styles.overlap}>
          <Avatar member={m} size={size} ringColor={ringColor} />
        </View>
      ))}
      {overflow > 0 && (
        <View style={[styles.circle, styles.overflow, shown.length > 0 && styles.overlap, { height: size, minWidth: size, borderRadius: size / 2 }, !!ringColor && { borderColor: ringColor }]}>
          <Text style={[styles.overflowText, { fontSize: size === 30 ? 13 : 10 }]} allowFontScaling={false}>+{overflow}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  overlap: { marginLeft: -8 },
  circle: { borderWidth: 2, borderColor: '#0A0A0A', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initial: { color: '#FFFFFF', fontWeight: '800' },
  overflow: { backgroundColor: '#2A2A2A', paddingHorizontal: 7 },
  overflowText: { color: '#FFFFFF', fontWeight: '700' },
});
