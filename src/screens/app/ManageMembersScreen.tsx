import React, { useState, useCallback, useRef } from 'react';
import { toast } from '../../lib/toast';
import { cache } from '../../lib/cache';
import {
  View, Text, StyleSheet, FlatList,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { AppStackParamList } from '../../types/navigation';
import PersonAvatar from '../../components/profile/PersonAvatar';
import ScreenHeader from '../../components/ScreenHeader';
import { SheetDivider } from '../../components/capsule/SheetRow';
import { SkeletonMemberRow } from '../../components/Skeleton';
import RetryPrompt from '../../components/RetryPrompt';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import ConfirmModal from '../../components/ConfirmModal';
import { reportError } from '../../lib/sentry';
import { MAX_FONT_SCALE, TEXT_GREY } from '../../lib/uiTokens';

type Props = NativeStackScreenProps<AppStackParamList, 'ManageMembers'>;

type MemberRow = {
  user_id: string;
  role: string;
  joined_at: string | null;
  users: { display_name: string; avatar_url: string | null } | null;
};

const roleLabel: Record<string, string> = {
  owner: 'Owner',
  contributor: 'Contributor',
  viewer: 'Viewer',
};

export default function ManageMembersScreen({ route, navigation }: Props) {
  const { capsuleId } = route.params;
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [currentUserId, setCurrentUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  // True once the list has loaded: later failures and refocuses keep the rows.
  const loaded = useRef(false);
  // Outlives pendingRemoval, so the sheet keeps its title while it closes.
  const removalName = useRef('');
  const [pendingRemoval, setPendingRemoval] = useState<{ userId: string; displayName: string } | null>(null);
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(loading);

  async function fetchMembers() {
    const session = sessionStore.get();
    if (!session) { navigation.goBack(); return; }
    setCurrentUserId(session.user.id);

    try {
      const { data, error } = await supabase
        .from('capsule_members')
        .select('user_id, role, joined_at, users(display_name, avatar_url)')
        .eq('capsule_id', capsuleId)
        .order('joined_at', { ascending: true });
      if (error) throw error;

      loaded.current = true;
      setFailed(false);
      setMembers((data ?? []) as MemberRow[]);
    } catch (error) {
      reportError(error, { where: 'ManageMembers.fetchMembers', extra: { capsuleId } });
      if (loaded.current) toast.error("Couldn't refresh. Try again.");
      else setFailed(true);
    }
  }

  function load() {
    if (!loaded.current) {
      setLoading(true);
      setFailed(false);
      resetTimeout();
    }
    fetchMembers().finally(() => setLoading(false));
  }

  useFocusEffect(useCallback(() => {
    load();
  }, [capsuleId]));

  function requestRemove(userId: string, displayName: string) {
    removalName.current = displayName;
    setPendingRemoval({ userId, displayName });
  }

  // Optimistic: the row disappears the moment the owner confirms; the delete
  // runs in the background and the row is restored (with a toast) on failure.
  // Reinserts just the removed row rather than restoring a whole-list
  // snapshot — with two removals in flight at once, restoring a stale
  // pre-both-removals snapshot would silently undo the OTHER one's
  // already-successful delete.
  function confirmRemove() {
    if (!pendingRemoval) return;
    const { userId, displayName } = pendingRemoval;
    const removedMember = members.find(m => m.user_id === userId) ?? null;
    setMembers(prev => prev.filter(m => m.user_id !== userId));
    setPendingRemoval(null);
    supabase
      .from('capsule_members')
      .delete()
      .eq('capsule_id', capsuleId)
      .eq('user_id', userId)
      .then(({ error }) => {
        if (error) {
          reportError(error, { where: 'ManageMembers.confirmRemove', extra: { capsuleId } });
          if (removedMember) {
            setMembers(prev =>
              prev.some(m => m.user_id === userId)
                ? prev
                : [...prev, removedMember].sort((a, b) =>
                    (a.joined_at ?? '') < (b.joined_at ?? '') ? -1 : 1
                  )
            );
          }
          toast.error(`Couldn't remove ${displayName}. Try again.`);
        } else {
          // A still-mounted CapsuleDetailScreen has its own copy of this
          // member list cached under `capsule:${capsuleId}` — invalidate it
          // so the removal is reflected there too (see CapsuleDetailScreen's
          // focus-refetch, added alongside this).
          cache.invalidate(`capsule:${capsuleId}`);
        }
      });
  }

  const header = <ScreenHeader title="People" onBack={() => navigation.goBack()} />;

  if (failed || (loading && timedOut)) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <RetryPrompt message={failed ? "Couldn't load the people here." : undefined} onRetry={load} />
      </SafeAreaView>
    );
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <View style={styles.list}>
          <SkeletonMemberRow />
          <SheetDivider />
          <SkeletonMemberRow />
          <SheetDivider />
          <SkeletonMemberRow />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {header}
      <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {members.length === 1 ? '1 person' : `${members.length} people`} in this capsule
      </Text>

      <FlatList
        data={members}
        keyExtractor={(item) => item.user_id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => {
          const isOwner = item.role === 'owner';
          const isSelf = item.user_id === currentUserId;
          const displayName = item.users?.display_name ?? 'Someone';
          const isPending = item.joined_at === null;

          return (
            <View style={styles.row}>
              <View style={isPending && styles.dimmed}>
                <PersonAvatar id={item.user_id} name={displayName} url={item.users?.avatar_url} size={44} fontSize={18} />
              </View>
              <View style={styles.info}>
                <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>{displayName}</Text>
                <Text style={styles.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {isPending ? 'Invited' : roleLabel[item.role] ?? item.role}
                </Text>
              </View>
              {!isOwner && !isSelf ? (
                <TouchableOpacity
                  style={styles.removeBtn}
                  onPress={() => requestRemove(item.user_id, displayName)}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${displayName}`}
                >
                  <Text style={styles.removeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Remove</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        }}
        ItemSeparatorComponent={SheetDivider}
      />

      <ConfirmModal
        visible={pendingRemoval !== null}
        title={`Remove ${removalName.current}?`}
        message="They lose access to this capsule right away."
        confirmLabel="Remove"
        destructive
        onConfirm={confirmRemove}
        onCancel={() => setPendingRemoval(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  subtitle: { fontSize: 14, color: TEXT_GREY, paddingHorizontal: 24, marginTop: 4, marginBottom: 8 },
  list: { paddingHorizontal: 24, paddingBottom: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  dimmed: { opacity: 0.45 },
  info: { flex: 1, gap: 3 },
  name: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  sub: { fontSize: 13, fontWeight: '500', color: TEXT_GREY },
  removeBtn: { minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  removeText: { fontSize: 13, fontWeight: '600', color: TEXT_GREY },
});
