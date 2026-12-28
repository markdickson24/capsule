import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Pencil, UserPlus } from '../capsule/CapsuleIcons';
import PressableScale from '../PressableScale';
import PersonAvatar from '../profile/PersonAvatar';
import { hitSlopFor } from '../../lib/uiTokens';
import type { CapsulePalette } from '../../lib/homeTypes';

export interface CardPerson { id: string; name: string; avatarUrl: string | null }

const PLACEHOLDER = 'Group name';

/** The coloured card at the top of a group form: who's in it and its name. */
export default function GroupCard({ palette, name, onChangeName, people, onPeople, pencil = false }: {
  palette: CapsulePalette;
  name: string;
  onChangeName: (name: string) => void;
  people: CardPerson[];
  onPeople: () => void;
  pencil?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const faces = people.length > 6 ? people.slice(0, 5) : people;
  const ring = { borderColor: palette.hero[1] };
  const count = people.length > 1 ? `${people.length} people` : 'Just you';

  return (
    <View style={styles.card}>
      {/* Corner to corner on a wide card: this end point keeps the middle colour in the other two corners. */}
      <LinearGradient colors={palette.hero} start={{ x: 0, y: 0 }} end={{ x: 0.37, y: 1.63 }} style={StyleSheet.absoluteFill} />
      <PressableScale style={styles.faces} hitSlop={hitSlopFor(44, 40)} onPress={onPeople} accessibilityRole="button" accessibilityLabel={`${count}, open people`}>
        {faces.map((person, i) => (
          <PersonAvatar key={person.id} id={person.id} name={person.name} url={person.avatarUrl} size={40} fontSize={15} style={[styles.face, ring, i > 0 && styles.overlap]} />
        ))}
        {people.length > faces.length && (
          <View style={[styles.face, styles.more, styles.overlap, ring]}>
            <Text style={styles.moreText} maxFontSizeMultiplier={1}>+{people.length - faces.length}</Text>
          </View>
        )}
        <Text style={styles.count} numberOfLines={1} maxFontSizeMultiplier={1.2}>{count}</Text>
      </PressableScale>
      <PressableScale style={styles.add} onPress={onPeople} accessibilityRole="button" accessibilityLabel="Add people">
        <UserPlus size={20} color="#FFFFFF" />
      </PressableScale>

      <Text style={styles.label} maxFontSizeMultiplier={1.2}>Name</Text>
      <View style={styles.nameRow}>
        {/* The text under the input gives it its width, so the pencil can follow the name.
            It also draws the hint: iOS now and then lays its own out too high at this size. */}
        <View style={focused || !name ? styles.nameFill : styles.nameHug}>
          <Text
            style={[styles.name, name ? styles.sizer : styles.hint]}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {name || PLACEHOLDER}
          </Text>
          <TextInput
            style={[styles.name, StyleSheet.absoluteFill]}
            value={name}
            onChangeText={onChangeName}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            selectionColor="#FFFFFF"
            maxLength={60}
            returnKeyType="done"
            maxFontSizeMultiplier={1.2}
            accessibilityLabel={PLACEHOLDER}
          />
        </View>
        {pencil && !focused && <Pencil size={20} color="#FFFFFF" />}
      </View>
      {focused && <Text style={styles.length} maxFontSizeMultiplier={1.2}>{name.length} / 60</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { height: 172, borderRadius: 24, overflow: 'hidden' },
  faces: { position: 'absolute', left: 18, top: 20, right: 74, flexDirection: 'row', alignItems: 'center' },
  face: { borderWidth: 2.5 },
  overlap: { marginLeft: -10 },
  more: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center' },
  moreText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  count: { flexShrink: 1, marginLeft: 10, fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  add: {
    position: 'absolute', top: 18, right: 18, width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center',
  },
  label: { position: 'absolute', left: 18, top: 88, fontSize: 13, fontWeight: '500', color: '#FFFFFF' },
  nameRow: { position: 'absolute', left: 18, right: 18, top: 104, flexDirection: 'row', alignItems: 'center', gap: 10 },
  nameFill: { flex: 1 },
  nameHug: { flexShrink: 1 },
  name: { height: 44, padding: 0, fontSize: 30, fontWeight: '800', letterSpacing: -0.6, color: '#FFFFFF' },
  sizer: { opacity: 0, lineHeight: 44, paddingRight: 2 },
  hint: { lineHeight: 44, color: 'rgba(255,255,255,0.5)' },
  length: { position: 'absolute', right: 18, bottom: 10, fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
});
