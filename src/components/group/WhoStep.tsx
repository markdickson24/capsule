import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Avatar } from '../capsule/AwardsParts';
import { Check, ChevronLeft, Close } from '../capsule/CapsuleIcons';
import { SearchIcon } from '../OutlineIcons';
import PressableScale from '../PressableScale';
import FormTopBar from './FormTopBar';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { useBlockedUsers } from '../../hooks/useBlockedUsers';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { usePeopleSearch } from '../../hooks/usePeopleSearch';
import { listFriends } from '../../lib/friends';
import { haptics } from '../../lib/haptics';
import { reportError } from '../../lib/sentry';
import type { CardPerson } from './GroupCard';

/** "Who's in?", the full-screen step of New group. */
export default function WhoStep({ added, onChange, onBack }: {
  added: CardPerson[];
  onChange: (added: CardPerson[]) => void;
  onBack: () => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const blocked = useBlockedUsers();
  const { search, setSearch, status, users } = usePeopleSearch();
  const [friends, setFriends] = useState<CardPerson[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    listFriends()
      .then(list => setFriends(
        list.map(f => ({ id: f.id, name: f.display_name, avatarUrl: f.avatar_url }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      ))
      .catch(err => {
        reportError(err, { where: 'WhoStep.listFriends' });
        setFailed(true);
      });
  }, []);
  useEffect(load, [load]);

  const picked = new Set(added.map(p => p.id));
  const searching = search.trim().length >= 2;
  const list = searching
    ? users.filter(u => !blocked.has(u.id)).map(u => ({ id: u.id, name: u.display_name ?? 'Unknown', avatarUrl: u.avatar_url }))
    : (friends ?? []).filter(f => !blocked.has(f.id));

  function toggle(person: CardPerson) {
    haptics.selection();
    onChange(picked.has(person.id) ? added.filter(p => p.id !== person.id) : [...added, person]);
  }

  const note = searching
    ? status === 'failed' ? 'Couldn’t search. Try again.' : status === 'done' && list.length === 0 ? 'No one found' : null
    : !failed && friends && list.length === 0 ? 'No friends yet. Search by name to add someone.' : null;
  const bottom = Math.max(insets.bottom, 16);
  const done = added.length ? `Done · ${added.length} added` : 'Done';

  return (
    <View style={styles.screen}>
      <FormTopBar icon={<ChevronLeft size={20} color="#FFFFFF" />} label="Back" onPress={onBack} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottom + 80 + keyboard }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heading}>
          <Text style={styles.title} maxFontSizeMultiplier={1.3} accessibilityRole="header">Who’s in?</Text>
          <Text style={styles.line} maxFontSizeMultiplier={1.3}>They join every capsule this group makes. You can add more later.</Text>
        </View>
        <View style={styles.search}>
          <SearchIcon size={18} color="#888888" />
          <TextInput
            style={styles.input}
            value={search}
            onChangeText={setSearch}
            placeholder="Search by name"
            placeholderTextColor={PLACEHOLDER_COLOR}
            autoCorrect={false}
            returnKeyType="search"
            maxFontSizeMultiplier={1.3}
            accessibilityLabel="Search by name"
          />
        </View>

        {added.length > 0 && (
          <View style={styles.block}>
            <Text style={styles.section} maxFontSizeMultiplier={1.3}>Added · {added.length}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
              {added.map(person => (
                <PressableScale
                  key={person.id}
                  style={styles.chip}
                  onPress={() => toggle(person)}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${person.name.split(' ')[0]}`}
                >
                  <Avatar member={person} size={56} fontSize={22} />
                  <View style={styles.badge}><Close size={10} color="#FFFFFF" /></View>
                  <Text style={styles.chipName} numberOfLines={1} maxFontSizeMultiplier={1.2}>{person.name.split(' ')[0]}</Text>
                </PressableScale>
              ))}
            </ScrollView>
          </View>
        )}

        <View>
          {!searching && <Text style={styles.section} maxFontSizeMultiplier={1.3}>Friends</Text>}
          {list.map(person => {
            const on = picked.has(person.id);
            return (
              <PressableScale
                key={person.id}
                style={styles.row}
                scaleTo={0.98}
                haptic={false}
                onPress={() => toggle(person)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={person.name}
              >
                <Avatar member={person} size={44} fontSize={18} />
                <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.3}>{person.name}</Text>
                <View style={[styles.check, on ? { backgroundColor: accentColor, borderColor: accentColor } : null]}>
                  {on && <Check size={14} color={onAccentColor} />}
                </View>
              </PressableScale>
            );
          })}
          {(searching ? status === 'searching' : !failed && !friends) && <ActivityIndicator color="#888888" style={styles.spinner} />}
          {!searching && failed && (
            <View style={styles.failed}>
              <Text style={styles.note}>Couldn’t load your friends.</Text>
              <PressableScale style={styles.retry} onPress={load} accessibilityRole="button" accessibilityLabel="Try again">
                <Text style={styles.retryText}>Try again</Text>
              </PressableScale>
            </View>
          )}
          {note && <Text style={styles.note}>{note}</Text>}
        </View>
      </ScrollView>
      <LinearGradient colors={['rgba(10,10,10,0)', '#0A0A0A']} locations={[0, 0.3]} style={[styles.fade, { height: bottom + 80 }]} pointerEvents="none" />
      <PressableScale
        style={[styles.done, { bottom, backgroundColor: accentColor }]}
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={done}
      >
        <Text style={[styles.doneText, { color: onAccentColor }]} maxFontSizeMultiplier={1.3}>{done}</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0A0A0A' },
  content: { paddingHorizontal: 16, paddingTop: 10, gap: 16 },
  heading: { gap: 8 },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.56, color: '#FFFFFF' },
  line: { fontSize: 13, fontWeight: '500', color: '#888888' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, borderRadius: 12, backgroundColor: '#1A1A1A', paddingHorizontal: 14 },
  input: { flex: 1, height: 48, fontSize: 15, fontWeight: '500', color: '#FFFFFF' },
  block: { gap: 10 },
  section: { fontSize: 17, fontWeight: '700', color: '#FFFFFF', marginBottom: 6 },
  chips: { gap: 14 },
  chip: { width: 56, alignItems: 'center', gap: 6 },
  chipName: { fontSize: 12, fontWeight: '500', color: '#FFFFFF' },
  badge: {
    position: 'absolute', right: -3, top: 0, width: 20, height: 20, borderRadius: 10,
    backgroundColor: '#3A3A3A', borderWidth: 2, borderColor: '#0A0A0A', alignItems: 'center', justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 58 },
  name: { flex: 1, fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: '#555555', alignItems: 'center', justifyContent: 'center' },
  spinner: { marginTop: 24 },
  failed: { alignItems: 'center', gap: 12 },
  note: { fontSize: 13, fontWeight: '500', color: '#888888', textAlign: 'center', paddingTop: 16 },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 10, backgroundColor: '#2A2A2A' },
  retryText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  done: { position: 'absolute', left: 16, right: 16, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  doneText: { fontSize: 17, fontWeight: '700' },
});
