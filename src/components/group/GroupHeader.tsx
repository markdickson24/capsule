import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PressableScale from '../PressableScale';
import PersonAvatar from '../profile/PersonAvatar';
import { ChevronRight, UserPlus } from '../capsule/CapsuleIcons';
import { paletteFor } from '../../lib/homeCapsules';
import type { GroupMemberProfile } from '../../lib/groups';

const MAX_CIRCLES = 6;

/** The group's colour, faces, name and schedule. Scrolls with the list. */
export default function GroupHeader({ groupId, name, members, meta, isCreator, onPeople, onNameHeight }: {
  groupId: string;
  name: string;
  /** Who to show: blocked people already left out. Null while loading. */
  members: GroupMemberProfile[] | null;
  meta: { people: string; schedule: string | null };
  isCreator: boolean;
  onPeople: () => void;
  onNameHeight: (height: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const colors = paletteFor(groupId).hero;
  const all = members ?? [];
  const faces = all.length > MAX_CIRCLES ? all.slice(0, MAX_CIRCLES - 1) : all;
  const more = all.length - faces.length;

  return (
    <View style={[styles.header, { paddingTop: insets.top + 106 }]}>
      {/* Covers the gap when the list is pulled down. */}
      <View style={[styles.above, { backgroundColor: colors[0] }]} />
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 0.79, y: 1.21 }} style={[styles.gradient, { height: insets.top + 264 }]} />
      <LinearGradient colors={['rgba(10,10,10,0)', '#0A0A0A']} style={[styles.fade, { top: insets.top + 96 }]} />

      <View style={styles.faces}>
        {faces.map((m, i) => (
          <PersonAvatar
            key={m.user_id}
            id={m.user_id}
            name={m.users?.display_name ?? ''}
            url={m.users?.avatar_url}
            size={56}
            fontSize={22}
            style={[styles.ring, i > 0 && styles.overlap]}
          />
        ))}
        {more > 0 && (
          <View style={[styles.circle, styles.ring, styles.overlap, styles.more]}>
            <Text style={styles.moreText} maxFontSizeMultiplier={1}>+{more}</Text>
          </View>
        )}
        {isCreator && (
          <PressableScale
            style={[styles.circle, styles.add, faces.length > 0 && styles.addGap]}
            onPress={onPeople}
            accessibilityRole="button"
            accessibilityLabel="Add people"
          >
            <UserPlus size={24} color="#FFFFFF" />
          </PressableScale>
        )}
      </View>

      <Text
        style={styles.name}
        numberOfLines={2}
        maxFontSizeMultiplier={1.2}
        accessibilityRole="header"
        onLayout={e => onNameHeight(e.nativeEvent.layout.height)}
      >
        {name}
      </Text>

      <View style={styles.meta}>
        {members && (
          <PressableScale style={styles.people} onPress={onPeople} accessibilityRole="button" accessibilityLabel={`${meta.people}, see people`}>
            <Text style={styles.metaText} maxFontSizeMultiplier={1.2}>{meta.people}</Text>
            {all.length > 1 && <ChevronRight size={14} color="rgba(255,255,255,0.82)" />}
          </PressableScale>
        )}
        {members && meta.schedule && <Text style={styles.metaText} maxFontSizeMultiplier={1.2}>·</Text>}
        {meta.schedule && (
          <Text style={[styles.metaText, styles.schedule]} numberOfLines={2} maxFontSizeMultiplier={1.2}>{meta.schedule}</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 16 },
  above: { position: 'absolute', left: 0, right: 0, top: -600, height: 600 },
  gradient: { position: 'absolute', left: 0, right: 0, top: 0 },
  fade: { position: 'absolute', left: 0, right: 0, height: 168 },
  faces: { flexDirection: 'row', height: 56 },
  circle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  ring: { borderWidth: 3, borderColor: '#0A0A0A' },
  overlap: { marginLeft: -10 },
  more: { backgroundColor: '#2A2A2A' },
  moreText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  add: {
    backgroundColor: 'rgba(0,0,0,0.25)',
    borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.7)',
  },
  addGap: { marginLeft: 10 },
  name: { marginTop: 14, fontSize: 32, lineHeight: 38, fontWeight: '900', letterSpacing: -0.96, color: '#FFFFFF' },
  // 44 tall for the button's sake; the negative margin keeps the text 7 under the name.
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, marginTop: -6, marginBottom: 18 },
  people: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 44 },
  schedule: { flexShrink: 1 },
  metaText: { fontSize: 14, fontWeight: '600', color: 'rgba(255,255,255,0.82)' },
});
