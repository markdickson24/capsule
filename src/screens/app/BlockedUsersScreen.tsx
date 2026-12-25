import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import ScriptTitle, { SCRIPT_BAR } from '../../components/brand/ScriptTitle';
import { supabase } from '../../lib/supabase';
import { blockStore } from '../../lib/blocks';
import { useBlockedUsers } from '../../hooks/useBlockedUsers';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { toast } from '../../lib/toast';
import { reportError } from '../../lib/sentry';
import { AppStackParamList } from '../../types/navigation';
import SkeletonBox, { SkeletonCircle } from '../../components/Skeleton';
import RetryPrompt from '../../components/RetryPrompt';
import PressableScale from '../../components/PressableScale';
import CircleButton from '../../components/profile/CircleButton';
import PersonAvatar from '../../components/profile/PersonAvatar';
import { ChevronLeft } from '../../components/capsule/CapsuleIcons';

type Props = NativeStackScreenProps<AppStackParamList, 'BlockedUsers'>;

type BlockedProfile = { id: string; display_name: string; avatar_url: string | null };

export default function BlockedUsersScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const blockedIds = useBlockedUsers();
  /** The block list itself: asked for again on each visit. */
  const [list, setList] = useState<'checking' | 'ok' | 'failed'>('checking');
  // blockStore only tracks IDs, so names and pictures are looked up here. Kept
  // after an unblock, so a failed one puts the person straight back.
  const [known, setKnown] = useState<ReadonlyMap<string, BlockedProfile>>(() => new Map());
  const knownRef = useRef(known);
  knownRef.current = known;
  const [namesFailed, setNamesFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Stable string of the ids: a same-size swap must still look the names up.
  const blockedKey = Array.from(blockedIds).sort().join(',');

  const check = useCallback(() => {
    blockStore.refresh().then(({ error }) => setList(error ? 'failed' : 'ok'));
  }, []);
  useFocusEffect(check);

  useEffect(() => {
    const ids = blockedKey ? blockedKey.split(',') : [];
    if (ids.every(id => knownRef.current.has(id))) return;
    let live = true;
    supabase
      .from('users')
      .select('id, display_name, avatar_url')
      .in('id', ids)
      .then(({ data, error }) => {
        if (!live) return;
        if (error) {
          reportError(error, { where: 'BlockedUsersScreen.names' });
          setNamesFailed(true);
          return;
        }
        const rows = new Map((data as BlockedProfile[] ?? []).map(p => [p.id, p]));
        setNamesFailed(false);
        setKnown(prev => new Map([
          ...prev,
          // An account with no profile row can still be unblocked.
          ...ids.map(id => [id, rows.get(id) ?? { id, display_name: 'Member', avatar_url: null }] as const),
        ]));
      });
    return () => { live = false; };
  }, [blockedKey, attempt]);

  const unknown = [...blockedIds].some(id => !known.has(id));
  const rows = [...blockedIds]
    .flatMap(id => known.get(id) ?? [])
    .sort((a, b) => (a.display_name ?? '').localeCompare(b.display_name ?? '') || a.id.localeCompare(b.id));

  // An empty store after a failed refresh is not "no one".
  const failed = (list === 'failed' && blockedIds.size === 0) || (unknown && namesFailed);
  const loading = !failed && ((list === 'checking' && blockedIds.size === 0) || unknown);
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(loading);

  function retry() {
    resetTimeout();
    setList('checking');
    setNamesFailed(false);
    setAttempt(n => n + 1);
    check();
  }

  function unblock(id: string) {
    blockStore.unblock(id).then(({ error }) => {
      if (error) toast.error('Couldn’t unblock — try again.');
    });
  }

  let body: React.ReactNode;
  if (failed || (loading && timedOut)) {
    body = <RetryPrompt onRetry={retry} message={failed ? 'Couldn’t load your blocked users.' : undefined} />;
  } else if (loading) {
    body = (
      <View style={styles.skeletons}>
        {[0, 1, 2].map(i => (
          <View key={i} style={styles.row}>
            <SkeletonCircle size={48} />
            <View style={styles.fill}><SkeletonBox width="55%" height={14} borderRadius={6} /></View>
            <SkeletonBox width={90} height={43} borderRadius={22} />
          </View>
        ))}
      </View>
    );
  } else if (rows.length === 0) {
    body = (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle} accessibilityRole="header">No one’s blocked</Text>
        <Text style={styles.emptyText}>If you block someone from their profile, they’ll show here. They aren’t told.</Text>
      </View>
    );
  } else {
    body = (
      <FlatList
        data={rows}
        keyExtractor={item => item.id}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        ListHeaderComponent={
          <Text style={styles.intro}>They aren’t told. You won’t see their photos or reactions anywhere in the app.</Text>
        }
        renderItem={({ item }) => {
          const name = item.display_name ?? 'Member';
          return (
            <View style={styles.row}>
              <PersonAvatar id={item.id} name={name} url={item.avatar_url} size={48} fontSize={19} />
              <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.3}>{name}</Text>
              <PressableScale
                style={styles.unblock}
                onPress={() => unblock(item.id)}
                accessibilityRole="button"
                accessibilityLabel={`Unblock ${name}`}
              >
                <Text style={styles.unblockText} maxFontSizeMultiplier={1.3}>Unblock</Text>
              </PressableScale>
            </View>
          );
        }}
      />
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.bar, { marginTop: insets.top + 4 }]}>
        <CircleButton label="Back" onPress={() => navigation.goBack()}>
          <ChevronLeft size={20} color="#FFFFFF" />
        </CircleButton>
        <View style={styles.barTitle}><ScriptTitle text="Blocked users" height={SCRIPT_BAR} /></View>
        {/* Balances the back button, so the title is centred. */}
        <View style={styles.spacer} />
      </View>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
  barTitle: { flex: 1, flexDirection: 'row', justifyContent: 'center' },
  spacer: { width: 44 },
  intro: {
    marginTop: 20, marginBottom: 18, paddingHorizontal: 16,
    fontSize: 14, fontWeight: '500', lineHeight: 20, color: '#888888',
  },
  skeletons: { marginTop: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 68, paddingHorizontal: 16 },
  fill: { flex: 1 },
  name: { flex: 1, fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  unblock: {
    height: 43, paddingHorizontal: 18, borderRadius: 22, backgroundColor: '#1A1A1A',
    alignItems: 'center', justifyContent: 'center',
  },
  unblockText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  empty: { marginTop: 28, paddingHorizontal: 16, gap: 12 },
  emptyTitle: { fontSize: 24, fontWeight: '800', letterSpacing: -0.36, color: '#FFFFFF' },
  emptyText: { fontSize: 14, fontWeight: '500', lineHeight: 20, color: '#888888' },
});
