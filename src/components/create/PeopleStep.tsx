import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, Platform, ScrollView, StyleProp, StyleSheet, Text, TextInput, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { PLACEHOLDER_COLOR, useTheme } from '../../context/ThemeContext';
import { transformAvatarUrl } from '../../lib/avatarUrl';
import { blockStore } from '../../lib/blocks';
import { listFriends, type FriendProfile } from '../../lib/friends';
import { haptics } from '../../lib/haptics';
import { reduceMotion, springTo, useReorderSlide } from '../../lib/motion';
import { reportError } from '../../lib/sentry';
import { colorFor } from '../home/AvatarStack';
import { icon } from '../home/HomeIcons';
import { Late } from '../Enter';
import LoadingBrand from '../LoadingBrand';
import PressableScale from '../PressableScale';
import { Search } from './CreateIcons';
import type { CreateDraft, PatchDraft } from './types';

// Path data from the Figma frames' icon exports.
const Cross = icon(11, 3, ['M8.25 2.75L2.75 8.25M2.75 2.75L8.25 8.25']);
const Tick = icon(15, 3, ['M12.5 3.75L5.625 10.625L2.5 7.5']);

/** The shell's button and its fade cover this much of the bottom. */
const BOTTOM_ROOM = 130;
const CHIP = 52;
const CHIP_GAP = 14;

/** A person as the create frames draw them: photo, or two initials on their colour. */
export function Face({ id, name, avatarUrl, size, fontSize, color, style }: {
  id: string; name: string; avatarUrl: string | null; size: number; fontSize: number;
  color?: string; style?: StyleProp<ViewStyle>;
}) {
  const uri = transformAvatarUrl(avatarUrl, size);
  // Array.from keeps a leading emoji's surrogate pair together.
  const initials = name.trim().split(/\s+/).slice(0, 2).map(w => Array.from(w)[0] ?? '').join('').toUpperCase() || '?';
  return (
    <View style={[styles.face, { width: size, height: size, borderRadius: size / 2, backgroundColor: color ?? colorFor(id) }, style]}>
      <Text style={[styles.initials, { fontSize }]} allowFontScaling={false}>{initials}</Text>
      {uri ? <Image source={uri} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" /> : null}
    </View>
  );
}

const day = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

function subtitle(d: CreateDraft): string {
  const from = d.startAt && d.startAt.getTime() > Date.now() ? ` from ${day(d.startAt)}` : '';
  const until = d.closeAt ? 'uploads close' : 'it opens';
  const add = `Everyone can add photos${from} until ${until}.`;
  // Without surprise mode only the owner gets to look early.
  if (!d.surprise) return `${add} Only you can peek before it opens.`;
  if (d.unlockMode === 'proximity') return `${add} Nobody sees a thing until you're all together.`;
  if (d.unlockMode === 'both') return `${add} Nobody sees a thing before ${day(d.unlockAt)}, and only once you're all together.`;
  return `${add} Nobody sees a thing before ${day(d.unlockAt)}.`;
}

/** One avatar in the Invited row. Pops in when picked; slides over when an earlier one leaves. */
function Chip({ person, index, pop, onRemove }: {
  person: FriendProfile; index: number; pop: boolean; onRemove: () => void;
}) {
  const scale = useRef(new Animated.Value(pop && !reduceMotion() ? 0 : 1)).current;
  useEffect(() => { springTo(scale, 1, 'bounce'); }, []);
  const slide = useReorderSlide(index, CHIP + CHIP_GAP);
  return (
    <Animated.View style={{ transform: [{ translateX: slide }, { scale }] }}>
      <PressableScale
        style={styles.chip}
        onPress={onRemove}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${person.display_name}`}
      >
        <View>
          <Face id={person.id} name={person.display_name} avatarUrl={person.avatar_url} size={CHIP} fontSize={19} />
          <View style={styles.remove}><Cross size={11} /></View>
        </View>
        <Text style={styles.chipName} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {person.display_name.trim().split(/\s+/)[0]}
        </Text>
      </PressableScale>
    </Animated.View>
  );
}

function FriendRow({ friend, selected, onToggle }: {
  friend: FriendProfile; selected: boolean; onToggle: () => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const scale = useRef(new Animated.Value(1)).current;
  const was = useRef(selected);
  useEffect(() => {
    if (was.current === selected) return;
    was.current = selected;
    if (reduceMotion()) return;
    scale.setValue(0.5);
    springTo(scale, 1, 'bounce');
  }, [selected]);
  return (
    <PressableScale
      style={styles.row}
      scaleTo={0.98}
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={friend.display_name}
    >
      <Face id={friend.id} name={friend.display_name} avatarUrl={friend.avatar_url} size={44} fontSize={16} />
      <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.3}>{friend.display_name}</Text>
      <Animated.View
        style={[styles.check, selected ? { backgroundColor: accentColor } : styles.unchecked, { transform: [{ scale }] }]}
      >
        {selected ? <Tick size={15} color={onAccentColor} /> : null}
      </Animated.View>
    </PressableScale>
  );
}

export default function PeopleStep({ draft, patch, limit, onFree, onLimit }: {
  draft: CreateDraft;
  patch: PatchDraft;
  /** Invitees allowed: the member cap without the owner. */
  limit: number;
  onFree: boolean;
  onLimit: () => void;
}) {
  const [friends, setFriends] = useState<FriendProfile[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [keyboard, setKeyboard] = useState(0);
  const [, setBlocks] = useState(0);
  const scroll = useRef<ScrollView>(null);
  const chips = useRef<ScrollView>(null);
  const searchY = useRef(0);
  const alive = useRef(true);
  // Runs ahead of the props, so quick taps don't drop one. Never reset from them:
  // a render can be a tap behind, and only this step changes the invitees.
  const picked = useRef(draft.invitees);
  // Chips already there when the step opens don't pop.
  const settled = useRef(false);

  const load = useCallback(() => {
    setFailed(false);
    listFriends()
      .then(list => {
        if (alive.current) setFriends([...list].sort((a, b) => a.display_name.localeCompare(b.display_name)));
      })
      .catch(err => {
        reportError(err, { where: 'PeopleStep.listFriends' });
        if (alive.current) setFailed(true);
      });
  }, []);

  useEffect(() => {
    alive.current = true;
    settled.current = true;
    load();
    const unsubscribe = blockStore.subscribe(() => setBlocks(n => n + 1));
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', e => setKeyboard(e.endCoordinates?.height ?? 0));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(0));
    return () => { alive.current = false; unsubscribe(); show.remove(); hide.remove(); };
  }, []);

  // With the keyboard up, the search field goes to the top so matches show under it.
  useEffect(() => {
    if (keyboard > 0) scroll.current?.scrollTo({ y: searchY.current - 8, animated: true });
  }, [keyboard]);

  function toggle(friend: FriendProfile) {
    const current = picked.current;
    const has = current.some(p => p.id === friend.id);
    if (!has && current.length >= limit) {
      Keyboard.dismiss();
      onLimit();
      return;
    }
    haptics.selection();
    picked.current = has ? current.filter(p => p.id !== friend.id) : [...current, friend];
    patch({ invitees: picked.current });
  }

  // Demo accounts stay: these are only accepted friends, not a search of everyone.
  const visible = (friends ?? []).filter(f => !blockStore.has(f.id));
  const needle = query.trim().toLowerCase();
  const matches = needle ? visible.filter(f => f.display_name.toLowerCase().includes(needle)) : visible;
  const selected = new Set(draft.invitees.map(p => p.id));
  const count = draft.invitees.length;
  const noFriends = friends !== null && visible.length === 0 && count === 0;

  return (
    <ScrollView
      ref={scroll}
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingBottom: BOTTOM_ROOM + keyboard }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.heading}>
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={1.3}>Who’s in?</Text>
        <Text style={styles.subtitle} maxFontSizeMultiplier={1.3}>{subtitle(draft)}</Text>
      </View>

      <View style={[styles.search, noFriends && styles.gone]} onLayout={e => { searchY.current = e.nativeEvent.layout.y; }}>
        <Search size={18} color="#888888" strokeWidth={2} />
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          placeholder="Search friends by name"
          placeholderTextColor={PLACEHOLDER_COLOR}
          autoCorrect={false}
          autoCapitalize="words"
          returnKeyType="search"
          clearButtonMode="while-editing"
          maxFontSizeMultiplier={1.3}
          accessibilityLabel="Search friends by name"
        />
      </View>

      {noFriends ? null : (<>
      <View style={styles.sectionRow}>
        <Text style={styles.section} maxFontSizeMultiplier={1.3}>Invited · {count}</Text>
        {onFree ? <Text style={styles.cap} maxFontSizeMultiplier={1.3}>Up to {limit + 1} on Free</Text> : null}
      </View>

      {/* Holds its height when empty, so the list doesn't jump under the finger on the first pick. */}
      <ScrollView
        ref={chips}
        horizontal
        style={styles.chips}
        contentContainerStyle={styles.chipsContent}
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        onContentSizeChange={() => chips.current?.scrollToEnd({ animated: settled.current })}
      >
        {count === 0 ? (
          <Text style={styles.none} maxFontSizeMultiplier={1.3}>Tap a friend below to invite them.</Text>
        ) : draft.invitees.map((p, i) => (
          <Chip key={p.id} person={p} index={i} pop={settled.current} onRemove={() => toggle(p)} />
        ))}
      </ScrollView>
      </>)}

      <Text style={styles.section} maxFontSizeMultiplier={1.3}>Friends</Text>

      {failed ? (
        <View style={styles.state}>
          <Text style={styles.stateText} maxFontSizeMultiplier={1.3}>Couldn’t load your friends.</Text>
          <PressableScale style={styles.retry} onPress={load} accessibilityRole="button" accessibilityLabel="Try again">
            <Text style={styles.retryText} maxFontSizeMultiplier={1.3}>Try again</Text>
          </PressableScale>
        </View>
      ) : friends === null ? (
        <Late after={300} style={styles.state}><LoadingBrand size="small" color="#888888" /></Late>
      ) : matches.length === 0 ? (
        <View style={styles.state}>
          <Text style={styles.stateText} maxFontSizeMultiplier={1.3}>
            {visible.length === 0
              ? 'No friends here yet. You can share an invite link once it’s locked.'
              : `No friends match “${query.trim()}”.`}
          </Text>
        </View>
      ) : (
        <View>
          {matches.map(f => (
            <FriendRow key={f.id} friend={f} selected={selected.has(f.id)} onToggle={() => toggle(f)} />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16, gap: 16 },
  heading: { gap: 6 },
  title: { fontSize: 28, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.56 },
  subtitle: { fontSize: 15, color: '#888888' },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 45,
    backgroundColor: '#1A1A1A', borderRadius: 12, paddingHorizontal: 14,
  },
  gone: { display: 'none' },
  input: { flex: 1, fontSize: 16, color: '#FFFFFF', paddingVertical: 13 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  section: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  cap: { fontSize: 13, fontWeight: '500', color: '#888888' },
  // Bleeds to the screen edges; the 2pt on top is room for the remove badge.
  chips: { flexGrow: 0, marginHorizontal: -16, marginTop: -2 },
  chipsContent: { paddingHorizontal: 16, paddingTop: 2, gap: CHIP_GAP, minHeight: 75 },
  none: { fontSize: 13, color: '#888888', alignSelf: 'center' },
  chip: { width: CHIP, alignItems: 'center', gap: 6 },
  chipName: { width: CHIP + 10, textAlign: 'center', fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  remove: {
    position: 'absolute', left: 36, top: -2, width: 20, height: 20, borderRadius: 10,
    backgroundColor: '#3A3A3A', borderWidth: 2, borderColor: '#0A0A0A', alignItems: 'center', justifyContent: 'center',
  },
  face: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initials: { color: '#FFFFFF', fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  check: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  unchecked: { borderWidth: 2, borderColor: '#555555' },
  state: { alignItems: 'center', gap: 12, paddingVertical: 24, paddingHorizontal: 16 },
  stateText: { fontSize: 14, color: '#888888', textAlign: 'center' },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 10, backgroundColor: '#2A2A2A' },
  retryText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
});
