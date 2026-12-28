import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import PersonAvatar from '../profile/PersonAvatar';
import type { HomeMember } from '../../lib/homeTypes';

function Avatar({ member, size, ringColor }: { member: HomeMember; size: 24 | 30; ringColor?: string }) {
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }, !!ringColor && { borderColor: ringColor }]}>
      {/* Sized to sit inside the 2pt ring. */}
      <PersonAvatar id={member.id} name={member.name} url={member.avatarUrl} size={size - 4} fontSize={size === 30 ? 13 : 10} />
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
    <View style={styles.row} accessible accessibilityLabel={`${count} ${count === 1 ? 'person' : 'people'}`}>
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
  overflow: { backgroundColor: '#2A2A2A', paddingHorizontal: 7 },
  overflowText: { color: '#FFFFFF', fontWeight: '700' },
});
