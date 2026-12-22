import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, FlatList, TouchableOpacity, RefreshControl,
  TextInput, Modal, Keyboard, ActivityIndicator,
} from 'react-native';
import { SafeAreaView, SafeAreaProvider } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Avatar } from './ProfileScreen';
import LoadingBrand from '../../components/LoadingBrand';
import RetryPrompt from '../../components/RetryPrompt';
import ScreenHeader from '../../components/ScreenHeader';
import { CloseIcon, SearchIcon, UserPlusIcon } from '../../components/OutlineIcons';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { useBlockedUsers } from '../../hooks/useBlockedUsers';
import { AppStackParamList } from '../../types/navigation';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { transformAvatarUrl } from '../../lib/avatarUrl';
import { blockStore } from '../../lib/blocks';
import { isDemoAccountId } from '../../lib/demoAccounts';
import { reportError } from '../../lib/sentry';
import { filterFriends, sharedLabel, sortFriends } from '../../lib/friendsList';
import {
  listFriends, listIncomingRequests, acceptFriendRequest, removeFriendship, sharedCapsules,
  type FriendProfile, type SharedCapsules,
} from '../../lib/friends';

type UserResult = { id: string; display_name: string | null; avatar_url: string | null };

type Props = NativeStackScreenProps<AppStackParamList, 'Friends'>;

/** Signed URLs for the thumbnails, keyed by storage key. */
async function signThumbnails(shared: SharedCapsules): Promise<Record<string, string>> {
  const keys = Object.values(shared).flatMap(s => (s.thumbnailKey ? [s.thumbnailKey] : []));
  if (keys.length === 0) return {};
  const { data, error } = await supabase.storage.from('capsule-media').createSignedUrls(keys, 3600);
  if (error) throw error;
  const urls: Record<string, string> = {};
  keys.forEach((key, i) => {
    const url = data?.[i]?.signedUrl;
    if (url) urls[key] = url;
  });
  return urls;
}

export default function FriendsScreen({ navigation }: Props) {
  const { accentColor, onAccentColor } = useTheme();
  const blocked = useBlockedUsers();
  const [incoming, setIncoming] = useState<FriendProfile[]>([]);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  // undefined = still loading (keep the space), null = couldn't load.
  const [shared, setShared] = useState<SharedCapsules | null | undefined>(undefined);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [showFind, setShowFind] = useState(false);
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(loading);
  const hasData = useRef(false);
  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const uid = sessionStore.get()?.user?.id;
    const run = ++latestLoad.current;
    // A newer load, sign-out or account switch makes this one's results void.
    const stale = () => run !== latestLoad.current || sessionStore.get()?.user?.id !== uid;

    // Started alongside the names, applied after them; null means it failed.
    const sharedRequest = sharedCapsules().catch(err => {
      reportError(err, { where: 'FriendsScreen.sharedCapsules' });
      return null;
    });

    try {
      const [inc, fr] = await Promise.all([listIncomingRequests(), listFriends()]);
      if (stale()) return;
      hasData.current = true;
      setIncoming(inc);
      setFriends(fr);
      setFailed(false);
      setLoading(false);
    } catch (err) {
      reportError(err, { where: 'FriendsScreen.load' });
      if (stale()) return;
      if (hasData.current) toast.error("Couldn't refresh — try again.");
      else setFailed(true);
      setLoading(false);
      return;
    }

    const next = await sharedRequest;
    if (stale()) return;
    if (!next) {
      setShared(prev => prev ?? null); // keep counts already on screen
      return;
    }
    setShared(next);
    try {
      const urls = await signThumbnails(next);
      if (!stale()) setThumbUrls(urls);
    } catch (err) {
      reportError(err, { where: 'FriendsScreen.signThumbnails' });
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  function retry() {
    resetTimeout();
    setFailed(false);
    setLoading(true);
    load();
  }

  function setRowBusy(id: string, on: boolean) {
    setBusy(prev => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      return next;
    });
  }

  async function accept(id: string) {
    setRowBusy(id, true);
    const { error } = await acceptFriendRequest(id);
    if (error) {
      setRowBusy(id, false);
      toast.error("Couldn't accept the request — try again.");
      return;
    }
    cache.invalidate('profile');
    // Move the row now, so a failed reload can't leave the request on screen.
    const accepted = incoming.find(p => p.id === id);
    setIncoming(prev => prev.filter(p => p.id !== id));
    if (accepted) setFriends(prev => (prev.some(p => p.id === id) ? prev : [...prev, accepted]));
    await load();
    setRowBusy(id, false);
  }

  async function decline(id: string) {
    setRowBusy(id, true);
    const declined = incoming.find(p => p.id === id);
    setIncoming(prev => prev.filter(p => p.id !== id)); // optimistic
    const { error } = await removeFriendship(id);
    setRowBusy(id, false);
    if (error && declined) {
      // Reinsert only the declined row — restoring a whole-list snapshot
      // here would resurrect rows a concurrent successful decline already
      // removed from both the list and the server.
      setIncoming(prev => (prev.some(p => p.id === id) ? prev : [declined, ...prev]));
      toast.error("Couldn't decline — try again.");
    }
  }

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  function openProfile(id: string) {
    navigation.navigate('PublicProfile', { userId: id });
  }

  const requests = incoming.filter(p => !blocked.has(p.id));
  const allFriends = friends.filter(p => !blocked.has(p.id));
  const visibleFriends = sortFriends(filterFriends(allFriends, query), shared ?? null);

  const findButton = (
    <TouchableOpacity
      style={[styles.findBtn, { backgroundColor: accentColor }]}
      onPress={() => setShowFind(true)}
      accessibilityRole="button"
    >
      <UserPlusIcon size={18} color={onAccentColor} />
      <Text style={[styles.findBtnText, { color: onAccentColor }]}>Find people</Text>
    </TouchableOpacity>
  );

  const listHeader = (
    <View style={[styles.header, visibleFriends.length > 0 && styles.headerBeforeRows]}>
      {allFriends.length > 0 && (
        <View style={styles.search}>
          <SearchIcon size={18} color="#888888" />
          <TextInput
            style={styles.searchText}
            value={query}
            onChangeText={setQuery}
            placeholder="Search friends"
            placeholderTextColor={PLACEHOLDER_COLOR}
            accessibilityLabel="Search friends"
            autoCorrect={false}
            returnKeyType="search"
          />
        </View>
      )}

      {requests.length > 0 && (
        <View style={styles.requests}>
          {requests.map(p => (
            <View key={p.id} style={styles.card}>
              <TouchableOpacity style={styles.cardMain} onPress={() => openProfile(p.id)} accessibilityRole="button">
                <Avatar url={p.avatar_url} name={p.display_name} size={44} />
                <View style={styles.text}>
                  <Text style={styles.name} numberOfLines={1}>{p.display_name}</Text>
                  <Text style={styles.sub} numberOfLines={1}>Wants to be friends</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.acceptBtn, { backgroundColor: accentColor }]}
                onPress={() => accept(p.id)}
                disabled={busy.has(p.id)}
                accessibilityRole="button"
                accessibilityLabel={`Accept friend request from ${p.display_name}`}
              >
                <Text style={[styles.acceptText, { color: onAccentColor }]}>{busy.has(p.id) ? '…' : 'Accept'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.iconTarget}
                onPress={() => decline(p.id)}
                disabled={busy.has(p.id)}
                accessibilityRole="button"
                accessibilityLabel={`Decline friend request from ${p.display_name}`}
              >
                <CloseIcon size={20} color="#888888" />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      {allFriends.length > 0 && visibleFriends.length > 0 && (
        <Text style={styles.count}>
          {`${allFriends.length} friend${allFriends.length === 1 ? '' : 's'}`}
        </Text>
      )}
    </View>
  );

  function renderFriend({ item }: { item: FriendProfile }) {
    const mutual = shared?.[item.id];
    const key = mutual?.thumbnailKey;
    const url = key ? thumbUrls[key] : undefined;
    return (
      <TouchableOpacity style={styles.row} onPress={() => openProfile(item.id)} accessibilityRole="button">
        <Avatar url={item.avatar_url} name={item.display_name} size={48} />
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={1}>{item.display_name}</Text>
          {shared !== null && (
            <Text style={styles.sub} numberOfLines={1}>
              {shared ? sharedLabel(mutual?.count ?? 0) : ' '}
            </Text>
          )}
        </View>
        {key && url ? (
          <Image source={{ uri: url, cacheKey: key }} style={styles.thumb} contentFit="cover" transition={200} />
        ) : (
          <View style={styles.thumb} />
        )}
      </TouchableOpacity>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader
        title="Friends"
        onBack={() => navigation.goBack()}
        right={
          <TouchableOpacity
            style={styles.iconTarget}
            onPress={() => setShowFind(true)}
            accessibilityRole="button"
            accessibilityLabel="Find people"
          >
            <UserPlusIcon size={22} color="#FFFFFF" />
          </TouchableOpacity>
        }
      />

      {loading ? (
        timedOut ? (
          <RetryPrompt onRetry={retry} />
        ) : (
          <LoadingBrand size="medium" color={accentColor} style={{ marginTop: 48 }} />
        )
      ) : failed ? (
        <RetryPrompt message="Couldn't load your friends" onRetry={retry} />
      ) : (
        <FlatList
          data={visibleFriends}
          keyExtractor={p => p.id}
          renderItem={renderFriend}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ItemSeparatorComponent={RowGap}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            <View style={styles.empty}>
              {allFriends.length === 0 ? (
                <>
                  <Ionicons name="people-outline" size={40} color="#555555" />
                  <Text style={styles.emptyText}>No friends yet</Text>
                  <Text style={styles.emptySub}>Search for people to send a friend request.</Text>
                </>
              ) : (
                <Text style={styles.emptyText}>No friends match</Text>
              )}
              {findButton}
            </View>
          }
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accentColor} />}
        />
      )}

      <FindPeopleModal
        visible={showFind}
        accentColor={accentColor}
        onClose={() => setShowFind(false)}
        onSelect={(id) => { setShowFind(false); openProfile(id); }}
      />
    </SafeAreaView>
  );
}

function RowGap() {
  return <View style={styles.rowGap} />;
}

// Lightweight people search — the empty state (and header icon) both open it, so
// "add friends from their profile" is no longer a dead end with no path to a
// profile. Mirrors CreateGroupScreen's debounced `users` ilike search; a tap
// routes to PublicProfile, where the Add Friend button lives.
function FindPeopleModal({
  visible, accentColor, onClose, onSelect,
}: {
  visible: boolean;
  accentColor: string;
  onClose: () => void;
  onSelect: (userId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<UserResult[]>([]);
  const [searching, setSearching] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const myId = sessionStore.get()?.user?.id ?? null;

  useEffect(() => {
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, []);

  function handleSearchChange(text: string) {
    setSearch(text);
    if (debounce.current) clearTimeout(debounce.current);
    if (text.trim().length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    debounce.current = setTimeout(async () => {
      const { data } = await supabase
        .from('users')
        .select('id, display_name, avatar_url')
        .ilike('display_name', `%${text.trim()}%`)
        .neq('id', myId ?? '')
        .limit(15);
      // Exclude blocked users and demo/marketing fixtures (see demoAccounts.ts).
      setResults((data ?? []).filter((u: UserResult) => !blockStore.has(u.id) && !isDemoAccountId(u.id)));
      setSearching(false);
    }, 300);
  }

  function close() {
    Keyboard.dismiss();
    setSearch('');
    setResults([]);
    onClose();
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      {/* A Modal is its own native window: without its own provider the
          SafeAreaView reads zero insets and the header slides under the
          status bar / Dynamic Island. */}
      <SafeAreaProvider>
      <SafeAreaView style={styles.container}>
        <View style={styles.navBar}>
          <TouchableOpacity onPress={close} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </TouchableOpacity>
          <Text style={styles.navTitle}>Find people</Text>
          <View style={{ width: 50 }} />
        </View>

        <View style={styles.findBody}>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={16} color="#555555" />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={handleSearchChange}
              placeholder="Search by name"
              placeholderTextColor={PLACEHOLDER_COLOR}
              autoFocus
              autoCorrect={false}
            />
            {searching && <ActivityIndicator size="small" color="#555555" />}
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: 8 }}>
            {results.map(u => (
              <TouchableOpacity key={u.id} style={styles.resultRow} onPress={() => onSelect(u.id)}>
                <View style={styles.resultMain}>
                  {u.avatar_url ? (
                    <Image source={transformAvatarUrl(u.avatar_url, 44)} style={styles.resultAvatar} contentFit="cover" />
                  ) : (
                    <Avatar url={null} name={u.display_name ?? '?'} size={44} />
                  )}
                  <Text style={[styles.name, styles.text]} numberOfLines={1}>{u.display_name ?? 'Unknown'}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#555555" />
              </TouchableOpacity>
            ))}
            {search.trim().length >= 2 && !searching && results.length === 0 && (
              <Text style={styles.findEmpty}>No one found by that name.</Text>
            )}
          </ScrollView>
        </View>
      </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  body: { paddingTop: 8, paddingHorizontal: 20, paddingBottom: 40 },
  header: { gap: 20 },
  headerBeforeRows: { marginBottom: 6 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#1A1A1A', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
  },
  searchText: { flex: 1, fontSize: 16, color: '#FFFFFF', padding: 0 },
  requests: { gap: 10 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#1A1A1A', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12,
  },
  cardMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  acceptBtn: {
    minHeight: 44, borderRadius: 14, paddingHorizontal: 16,
    alignItems: 'center', justifyContent: 'center',
  },
  acceptText: { fontSize: 16, fontWeight: '600' },
  iconTarget: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  count: { fontSize: 13, fontWeight: '600', color: '#888888' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowGap: { height: 6 },
  text: { flex: 1 },
  name: { fontSize: 16, color: '#FFFFFF', fontWeight: '600' },
  sub: { fontSize: 13, color: '#888888', marginTop: 2 },
  thumb: { width: 48, height: 48, borderRadius: 10 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 40 },
  emptyText: { fontSize: 18, fontWeight: '700', color: '#FFFFFF', marginTop: 4 },
  emptySub: { fontSize: 14, color: '#888888', textAlign: 'center' },
  findBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderRadius: 14, paddingVertical: 12, paddingHorizontal: 20, marginTop: 12,
  },
  findBtnText: { fontSize: 15, fontWeight: '700' },

  // Find people modal
  navBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 12,
  },
  navTitle: { fontSize: 17, fontWeight: '600', color: '#FFFFFF' },
  findBody: { flex: 1, paddingHorizontal: 20 },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#1A1A1A', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
    borderWidth: 1, borderColor: '#2A2A2A',
  },
  searchInput: { flex: 1, fontSize: 15, color: '#FFFFFF' },
  resultRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#1A1A1A',
  },
  resultMain: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  resultAvatar: { width: 44, height: 44, borderRadius: 22 },
  findEmpty: { fontSize: 14, color: '#888888', textAlign: 'center', marginTop: 32 },
});
