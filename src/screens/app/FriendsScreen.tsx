import React, { useCallback, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, FlatList, TouchableOpacity, RefreshControl,
  TextInput, Modal, Keyboard, ActivityIndicator,
} from 'react-native';
import { SafeAreaView, SafeAreaProvider } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import PersonAvatar from '../../components/profile/PersonAvatar';
import MainButton from '../../components/MainButton';
import LoadingBrand from '../../components/LoadingBrand';
import RetryPrompt from '../../components/RetryPrompt';
import ScreenHeader from '../../components/ScreenHeader';
import { CloseIcon, SearchIcon, UserPlusIcon } from '../../components/OutlineIcons';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { useBlockedUsers } from '../../hooks/useBlockedUsers';
import { usePeopleSearch } from '../../hooks/usePeopleSearch';
import { AppStackParamList } from '../../types/navigation';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { reportError } from '../../lib/sentry';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import { filterFriends, sharedLabel, sortFriends } from '../../lib/friendsList';
import {
  listFriends, listIncomingRequests, acceptFriendRequest, declineFriendRequest, sharedCapsules,
  type FriendProfile, type SharedCapsules,
} from '../../lib/friends';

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
  const { accentColor } = useTheme();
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
      if (hasData.current) toast.error("Couldn't refresh. Try again.");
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
    const { error, status } = await acceptFriendRequest(id);
    if (error) {
      setRowBusy(id, false);
      toast.error("Couldn't accept the request. Try again.");
      return;
    }
    if (status && status !== 'friends') {
      setIncoming(prev => prev.filter(p => p.id !== id));
      setRowBusy(id, false);
      toast.error('That request is no longer there.');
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
    const { error, status } = await declineFriendRequest(id);
    setRowBusy(id, false);
    if (status === 'friends') {
      // Already accepted elsewhere: they belong in the list.
      cache.invalidate('profile');
      load();
    }
    if (error && declined) {
      // Reinsert only the declined row — restoring a whole-list snapshot
      // here would resurrect rows a concurrent successful decline already
      // removed from both the list and the server.
      setIncoming(prev => (prev.some(p => p.id === id) ? prev : [declined, ...prev]));
      toast.error("Couldn't decline. Try again.");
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
    <MainButton
      label="Find people"
      icon={<UserPlusIcon size={20} color="#0A0A0A" />}
      onPress={() => setShowFind(true)}
    />
  );

  const listHeader = (
    <View style={[styles.header, visibleFriends.length > 0 && styles.headerBeforeRows]}>
      {allFriends.length > 0 && (
        <View style={styles.search}>
          <SearchIcon size={18} color="#888888" />
          <TextInput
            maxFontSizeMultiplier={MAX_FONT_SCALE}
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
                <PersonAvatar id={p.id} name={p.display_name ?? '?'} url={p.avatar_url} size={44} />
                <View style={styles.text}>
                  <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>{p.display_name}</Text>
                  <Text style={styles.sub} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>Wants to be friends</Text>
                </View>
              </TouchableOpacity>
              <MainButton
                label="Accept"
                style={styles.acceptBtn}
                onPress={() => accept(p.id)}
                loading={busy.has(p.id)}
                accessibilityLabel={`Accept friend request from ${p.display_name}`}
              />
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
        <Text style={styles.count} maxFontSizeMultiplier={MAX_FONT_SCALE}>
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
        <PersonAvatar id={item.id} name={item.display_name ?? '?'} url={item.avatar_url} size={48} />
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>{item.display_name}</Text>
          {shared !== null && (
            <Text style={styles.sub} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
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
                <Text style={styles.emptyTitle} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>No friends yet</Text>
              ) : (
                <Text style={styles.emptyText} maxFontSizeMultiplier={MAX_FONT_SCALE}>No friends match</Text>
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
// profile. A tap routes to PublicProfile, where the Add Friend button lives.
function FindPeopleModal({
  visible, accentColor, onClose, onSelect,
}: {
  visible: boolean;
  accentColor: string;
  onClose: () => void;
  onSelect: (userId: string) => void;
}) {
  const { search, setSearch, status, users } = usePeopleSearch();
  const blocked = useBlockedUsers();
  const results = users.filter(u => !blocked.has(u.id));

  function close() {
    Keyboard.dismiss();
    setSearch('');
    onClose();
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      {/* A Modal is its own native window: without its own provider the
          SafeAreaView reads zero insets and the header slides under the
          status bar / Dynamic Island. */}
      <SafeAreaProvider>
      <SafeAreaView style={styles.container}>
        <ScreenHeader title="Find people" onBack={close} />

        <View style={styles.findBody}>
          <View style={styles.searchBox}>
            <SearchIcon size={18} color="#888888" />
            <TextInput
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder="Search by name"
              accessibilityLabel="Search by name"
              placeholderTextColor={PLACEHOLDER_COLOR}
              autoFocus
              autoCorrect={false}
            />
            {status === 'searching' && <ActivityIndicator size="small" color="#555555" />}
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: 8 }}>
            {results.map(u => (
              <TouchableOpacity key={u.id} style={styles.resultRow} onPress={() => onSelect(u.id)} accessibilityRole="button">
                <View style={styles.resultMain}>
                  <PersonAvatar id={u.id} name={u.display_name ?? '?'} url={u.avatar_url} size={48} />
                  <Text style={[styles.name, styles.text]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>{u.display_name ?? 'Unknown'}</Text>
                </View>
              </TouchableOpacity>
            ))}
            {status === 'failed' && (
              <Text style={styles.findEmpty} maxFontSizeMultiplier={MAX_FONT_SCALE}>Couldn’t search. Try again.</Text>
            )}
            {status === 'done' && results.length === 0 && (
              <Text style={styles.findEmpty} maxFontSizeMultiplier={MAX_FONT_SCALE}>No one found by that name.</Text>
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
  acceptBtn: { minHeight: 44, borderRadius: 22, paddingHorizontal: 16 },
  iconTarget: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  count: { fontSize: 13, fontWeight: '600', color: '#888888' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowGap: { height: 6 },
  text: { flex: 1 },
  name: { fontSize: 16, color: '#FFFFFF', fontWeight: '600' },
  sub: { fontSize: 13, color: '#888888', marginTop: 2 },
  thumb: { width: 48, height: 48, borderRadius: 10 },
  empty: { gap: 16, paddingVertical: 40 },
  emptyTitle: { fontSize: 24, fontWeight: '800', letterSpacing: -0.36, color: '#FFFFFF' },
  emptyText: { fontSize: 14, color: '#888888' },

  // Find people modal
  findBody: { flex: 1, paddingTop: 8, paddingHorizontal: 20 },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#1A1A1A', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
  },
  searchInput: { flex: 1, fontSize: 16, color: '#FFFFFF', padding: 0 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, marginBottom: 6 },
  resultMain: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  findEmpty: { fontSize: 14, color: '#888888', textAlign: 'center', marginTop: 32 },
});
