import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  View, Text, StyleSheet, Animated,
  TouchableOpacity, RefreshControl,
  NativeSyntheticEvent, NativeScrollEvent,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import ScriptTitle from '../../components/brand/ScriptTitle';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { AppStackParamList } from '../../types/navigation';
import { useTheme } from '../../context/ThemeContext';
import { SkeletonNotificationRow } from '../../components/Skeleton';
import RetryPrompt from '../../components/RetryPrompt';
import TabSafeArea from '../../components/TabSafeArea';
import ConfirmModal from '../../components/ConfirmModal';
import AlertRow, { CapsulePicture, PersonPicture } from '../../components/alerts/AlertRow';
import NeedsAnswerCard from '../../components/alerts/NeedsAnswerCard';
import { Bell } from '../../components/PeopleIcons';
import { Lock } from '../../components/capsule/CapsuleIcons';
import { useCachedFetch } from '../../hooks/useCachedFetch';
import { useCapsuleCovers } from '../../hooks/useCapsuleCovers';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { acceptFriendRequest, declineFriendRequest } from '../../lib/friends';
import { haptics } from '../../lib/haptics';
import { useListItemEntrance, useFadeIn } from '../../lib/animations';
import { capsuleCap, GROUP_FULL_MESSAGE } from '../../lib/tierLimits';
import { proGateHit } from '../../lib/proGate';
import { reportError } from '../../lib/sentry';
import { hitSlopFor } from '../../lib/uiTokens';
import {
  alertSections,
  coverRows,
  inviteSubtitle,
  isFromBlocked,
  type DisplayNotification,
  type NotificationRow,
} from '../../lib/alertsList';
import {
  groupNotifications,
  isGroupedPerCapsule,
  notificationKey,
  sweptTypes,
} from '../../lib/notificationGrouping';
import { blockStore } from '../../lib/blocks';
import { useBlockedUsers } from '../../hooks/useBlockedUsers';

function isCapsuleNav(type: NotificationRow['type']) {
  return (
    type === 'unlock' ||
    type === 'unlock_reminder' ||
    type === 'reaction' ||
    type === 'superlative_suggested' ||
    type === 'superlative_closing_soon' ||
    type === 'superlative_won' ||
    type === 'group_capsule' ||
    type === 'contribution_activity' ||
    type === 'contribution_nudge' ||
    type === 'capsule_started'
  );
}

type PendingMember = {
  id: string;
  capsule_id: string;
};

type NotifData = {
  notifications: DisplayNotification[];
  pendingMap: Record<string, string>;
};

// Some types collapse to one row per capsule — see
// src/lib/notificationGrouping.ts.
function processNotifications(raw: NotificationRow[]): DisplayNotification[] {
  return groupNotifications(raw);
}

function AnimatedNotificationCard({ index, children }: { index: number; children: React.ReactNode }) {
  const entrance = useListItemEntrance(index);
  return <Animated.View style={entrance}>{children}</Animated.View>;
}

export default function NotificationsScreen() {
  const { accentColor } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const [cached] = useState(() => cache.get<NotifData>('notifications'));
  const [notifications, setNotifications] = useState<DisplayNotification[]>(cached?.notifications ?? []);
  const [pendingMap, setPendingMap] = useState<Record<string, string>>(cached?.pendingMap ?? {});
  // Once a list is up it stays up through refetches and failed ones.
  const [loaded, setLoaded] = useState(!!cached);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // The invite or friend request whose decline is waiting on a yes.
  const [declining, setDeclining] = useState<DisplayNotification | null>(null);
  const headerAnim = useFadeIn(0, 250);

  const scrollY = useRef(new Animated.Value(0)).current;
  const [barShown, setBarShown] = useState(false);
  const onScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    {
      useNativeDriver: true,
      listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => setBarShown(e.nativeEvent.contentOffset.y >= 46),
    },
  ), [scrollY]);

  const blockedIds = useBlockedUsers();
  // By content: the hook hands out a new Set on every refresh.
  const blockedKey = [...blockedIds].sort().join();
  const seenBlockedKey = useRef(blockedKey);
  useEffect(() => {
    if (seenBlockedKey.current === blockedKey) return;
    seenBlockedKey.current = blockedKey;
    // Grouped counts can only be redone by a refetch.
    cache.invalidate('notifications');
  }, [blockedKey]);

  // The tab badge counts every unread row, so hidden ones are marked read.
  // Once per id: a silently refused update must not loop.
  const sweptIds = useRef(new Set<string>());
  async function markBlockedRead(userId: string, ids: string[]) {
    const fresh = ids.filter(id => !sweptIds.current.has(id));
    if (fresh.length === 0 || sessionStore.get()?.user?.id !== userId) return;
    for (const id of fresh) sweptIds.current.add(id);
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', userId)
      .in('id', fresh);
    if (error) {
      reportError(error, { where: 'NotificationsScreen.markBlockedRead' });
      return;
    }
    cache.invalidate('notifications');
  }

  // Null on failure: cache.get reads it as a miss, so the next focus refetches
  // instead of showing an empty "all caught up".
  const { refresh } = useCachedFetch<NotifData | null>(
    'notifications',
    async () => {
      const session = sessionStore.get();
      const userId = session?.user?.id;
      if (!userId) {
        setLoaded(true);
        return { notifications: [], pendingMap: {} };
      }

      const [notifsRes, pendingRes] = await Promise.all([
        supabase
          .from('notifications')
          .select('id, capsule_id, group_id, actor_id, type, sent_at, read_at, count, capsules(id, owner_id, title, unlock_at, status, cover_key, superlative_voting_closes_at, owner:users!capsules_owner_id_fkey(display_name)), groups(name), actor:users!notifications_actor_id_fkey(id, display_name, avatar_url)')
          .eq('user_id', userId)
          .is('read_at', null)
          .order('sent_at', { ascending: false })
          .limit(100),
        supabase
          .from('capsule_members')
          .select('id, capsule_id')
          .eq('user_id', userId)
          .is('joined_at', null)
          .neq('role', 'owner'),
      ]);

      // Without the pending rows every invite would read as "Joined".
      const error = notifsRes.error ?? pendingRes.error;
      if (error) {
        reportError(error, { where: 'NotificationsScreen.load' });
        setFailed(true);
        return null;
      }

      const blocked = blockStore.get();
      const rows = (notifsRes.data ?? []) as unknown as NotificationRow[];
      const notifs = processNotifications(rows.filter(n => !isFromBlocked(n, blocked)));
      void markBlockedRead(userId, rows.filter(n => isFromBlocked(n, blocked)).map(n => n.id));
      const map: Record<string, string> = {};
      for (const m of (pendingRes.data ?? []) as PendingMember[]) {
        map[m.capsule_id] = m.id;
      }

      setNotifications(notifs);
      setPendingMap(map);
      setLoaded(true);
      setFailed(false);
      return { notifications: notifs, pendingMap: map };
    },
  );

  // Hides a fresh block at once; grouped rows wait for the refetch.
  const visible = notifications.filter(n => isGroupedPerCapsule(n) || !isFromBlocked(n, blockedIds));

  const { timedOut, reset: resetTimeout } = useLoadingTimeout(!loaded && !failed);
  const covers = useCapsuleCovers(coverRows(notifications));

  function dismiss(item: DisplayNotification) {
    // Optimistic remove
    if (isGroupedPerCapsule(item)) {
      setNotifications(prev => prev.filter(n => !(n.type === item.type && n.capsule_id === item.capsule_id)));
    } else {
      setNotifications(prev => prev.filter(n => n.id !== item.id));
    }
    void persistRead(item);
  }

  // Persist read_at. IMPORTANT: a supabase query only runs when it is awaited /
  // then'd — a bare `supabase...update()` expression is a silent no-op, which is
  // why dismissed notifications (e.g. an accepted friend request) kept reappearing
  // after a tab switch. We await, then invalidate the cache *after* the write
  // commits so a focus-refetch can't resurrect the row from the still-unread DB state.
  async function persistRead(item: DisplayNotification) {
    const session = sessionStore.get();
    if (!session) return;
    const now = new Date().toISOString();
    // A collapsed row (one per capsule) stands for every unread row it folded
    // or hid for that capsule, so mark them all read.
    const query = isGroupedPerCapsule(item) && item.capsule_id
      ? supabase.from('notifications')
          .update({ read_at: now })
          .eq('user_id', session.user.id)
          .eq('capsule_id', item.capsule_id)
          .in('type', sweptTypes(item))
          // Only sweep rows the user could actually have seen: the grouped
          // card is the NEWEST fetched row (its sent_at is the group's
          // ceiling), so a row arriving server-side after the last
          // fetch must not be marked read before it was ever surfaced.
          .is('read_at', null)
          .lte('sent_at', item.sent_at)
      : supabase.from('notifications').update({ read_at: now }).eq('id', item.id);
    const { error } = await query;
    if (error) {
      console.warn('Failed to mark notification read:', error.message);
      toast.error("Couldn't save that. The alert may come back.");
      return;
    }
    cache.invalidate('notifications');
  }

  // Reinsert a single optimistically-removed notification on rollback,
  // rather than restoring a whole-list snapshot: with two actions in flight
  // at once (e.g. accept an invite, decline a friend request), restoring a
  // stale full-array snapshot from before EITHER action would silently undo
  // the other one's already-successful removal. Reinserting just this item
  // (if it isn't already back) composes correctly regardless of what else
  // changed in the meantime.
  function reinsertNotification(item: DisplayNotification) {
    setNotifications(prev =>
      prev.some(n => n.id === item.id)
        ? prev
        : [...prev, item].sort((a, b) => (a.sent_at < b.sent_at ? 1 : -1))
    );
  }

  // Optimistic accept: the card clears and the capsule opens immediately;
  // the membership write happens in the background. On failure everything is
  // rolled back and the global toast reaches the user wherever they are.
  // read_at is only persisted AFTER the write commits — persisting it up
  // front on a failed accept would orphan the invite forever.
  async function accept(notif: DisplayNotification) {
    const capsuleId = notif.capsule_id;
    if (!capsuleId) return;
    const memberId = pendingMap[capsuleId];
    if (!memberId) return;

    // Member cap keys off the capsule OWNER's tier, not the accepting user's
    // — and the accepting user is a guest by definition here, so a full
    // capsule is only ever informational, never a paywall (see
    // src/lib/proGate.ts / CLAUDE.md "owner vs guest"). Checked before any
    // optimistic UI change so a blocked accept leaves the invite pending,
    // untouched, instead of navigating into a capsule the write then fails
    // to join.
    const [capsuleRes, countRes] = await Promise.all([
      supabase
        .from('capsules')
        .select('from_schedule, group:groups!capsules_group_id_fkey(member_limit, photo_limit), owner:users!capsules_owner_id_fkey(subscription_tier)')
        .eq('id', capsuleId)
        .single(),
      supabase
        .from('capsule_members')
        .select('id', { count: 'exact', head: true })
        .eq('capsule_id', capsuleId)
        // Exclude the accepting user's own already-inserted pending row —
        // accepting only flips its joined_at, it adds no new row, so
        // counting it here double-counts the invitee against the cap and
        // deadlocks them out of ever accepting (see FIX 1 in review notes).
        .neq('id', memberId),
    ]);
    const limit = capsuleCap(capsuleRes.data as any, 'membersPerCapsule');
    const otherMemberCount = countRes.count ?? 0;
    if (limit && otherMemberCount >= limit.cap) {
      if (limit.fromGroup) { toast.error(GROUP_FULL_MESSAGE); return; }
      proGateHit({
        currentUserIsHost: false,
        guestMessage: 'This capsule is full. Its host is on the free plan.',
        title: 'This capsule is full',
      });
      return;
    }

    haptics.success();
    setNotifications(prev => prev.filter(n => n.id !== notif.id));
    setPendingMap(prev => {
      const next = { ...prev };
      delete next[capsuleId];
      return next;
    });
    navigation.navigate('CapsuleDetail', { capsuleId });

    supabase
      .from('capsule_members')
      .update({ joined_at: new Date().toISOString() })
      .eq('id', memberId)
      .then(({ error }) => {
        if (error) {
          reinsertNotification(notif);
          setPendingMap(prev => ({ ...prev, [capsuleId]: memberId }));
          toast.error("Couldn't accept the invite. Try again.");
        } else {
          void persistRead(notif);
          cache.invalidate('capsules', 'profile', 'home-invites');
        }
      });
  }

  // Decline a pending invite: delete the pending capsule_members row so it
  // doesn't linger forever as the invite's only entry point (dismiss/mark-read
  // used to be the only "no", which left the row — and the owner's ghost
  // "pending" member in ManageMembers — orphaned with no way to ever act on
  // it again). Mirrors declineFriend's optimistic-remove + rollback pattern.
  function declineInvite(item: DisplayNotification) {
    const capsuleId = item.capsule_id;
    if (!capsuleId) return;
    const memberId = pendingMap[capsuleId];
    if (!memberId) return;

    haptics.light();
    setNotifications(prev => prev.filter(n => n.id !== item.id));
    setPendingMap(prev => {
      const next = { ...prev };
      delete next[capsuleId];
      return next;
    });

    supabase
      .from('capsule_members')
      .delete()
      .eq('id', memberId)
      // The capsule_members_delete RLS policy allows the capsule OWNER to
      // delete any row, or a member to delete their OWN row while it's still
      // pending (joined_at is null) — see
      // 20260915130000_capsule_members_delete_self_decline.sql. A delete
      // that still matches nobody's row (e.g. it was already accepted or
      // removed by someone else) comes back as { error: null } (PostgREST
      // has no "0 rows affected" error), so without .select() here that
      // silently "succeeds" and persistRead marks the invite read forever
      // while the pending row survives untouched. Requesting the deleted rows
      // back lets us tell a real delete apart from a zero-row RLS no-op.
      .select('id')
      .then(({ data, error }) => {
        if (error || !data || data.length === 0) {
          reinsertNotification(item);
          setPendingMap(prev => ({ ...prev, [capsuleId]: memberId }));
          toast.error("Couldn't decline the invite. Try again.");
          reportError(error ?? new Error('Declining an invite removed no row'), {
            where: 'NotificationsScreen.declineInvite',
            extra: { capsuleId },
          });
        } else {
          void persistRead(item);
          cache.invalidate('home-invites');
        }
      });
  }

  function acceptFriend(item: DisplayNotification) {
    if (!item.actor_id) return;
    haptics.success();
    setNotifications(prev => prev.filter(n => n.id !== item.id));
    acceptFriendRequest(item.actor_id).then(({ error, status }) => {
      if (error) {
        reinsertNotification(item);
        toast.error("Couldn't accept the request. Try again.");
      } else if (status !== undefined && status !== 'friends') {
        void persistRead(item);
        toast.error('That request is no longer there.');
      } else {
        void persistRead(item);
        cache.invalidate('profile');
      }
    });
  }

  function declineFriend(item: DisplayNotification) {
    if (!item.actor_id) return;
    haptics.light();
    setNotifications(prev => prev.filter(n => n.id !== item.id));
    declineFriendRequest(item.actor_id).then(({ error }) => {
      if (error) {
        reinsertNotification(item);
        toast.error("Couldn't decline the request. Try again.");
      } else {
        void persistRead(item);
      }
    });
  }

  async function onRefresh() {
    setRefreshing(true);
    cache.invalidate('notifications');
    setRefreshing(false);
  }

  // A card requires a decision (and must survive "mark all read"): a still-pending
  // invite (dismissing it would orphan the membership — see the invite Decline
  // pattern above) or a friend request. Everything else is informational.
  function isActionable(n: DisplayNotification): boolean {
    return (
      (n.type === 'invite' && !!n.capsule_id && !!pendingMap[n.capsule_id]) ||
      n.type === 'friend_request'
    );
  }

  // Clear the informational backlog in one tap after an unlock-day pile-up
  // (reactions + award results + unlock alerts). Leaves actionable cards alone —
  // the DB update excludes invite/friend_request types so nothing gets orphaned.
  function markAllRead() {
    const session = sessionStore.get();
    if (!session) return;
    const toClear = visible.filter(n => !isActionable(n));
    if (toClear.length === 0) return;

    haptics.light();
    const snapshot = notifications;
    setNotifications(prev => prev.filter(isActionable));
    const now = new Date().toISOString();
    // Accepted invites are safe to clear, but only by id: a pending one of the
    // same type must never be swept up.
    const joinedIds = toClear.filter(n => n.type === 'invite').map(n => n.id);
    Promise.all([
      supabase
        .from('notifications')
        .update({ read_at: now })
        .eq('user_id', session.user.id)
        .is('read_at', null)
        .neq('type', 'invite')
        .neq('type', 'friend_request'),
      joinedIds.length > 0
        ? supabase.from('notifications').update({ read_at: now }).in('id', joinedIds)
        : { error: null },
    ]).then(results => {
      if (results.some(r => r.error)) {
        setNotifications(snapshot);
        toast.error("Couldn't mark all as read. Try again.");
      } else {
        cache.invalidate('notifications');
      }
    });
  }

  function open(item: DisplayNotification) {
    if (isCapsuleNav(item.type) && item.capsule_id) {
      dismiss(item);
      navigation.navigate('CapsuleDetail', { capsuleId: item.capsule_id });
    } else if (item.type === 'invite' && item.capsule_id && !pendingMap[item.capsule_id]) {
      // accepted invite — tap to open capsule and dismiss
      dismiss(item);
      navigation.navigate('CapsuleDetail', { capsuleId: item.capsule_id });
    } else if (item.type === 'friend_accept' && item.actor_id) {
      dismiss(item);
      navigation.navigate('PublicProfile', { userId: item.actor_id });
    } else if (item.type === 'group_capsule_upcoming' && item.group_id) {
      dismiss(item);
      navigation.navigate('GroupDetail', { groupId: item.group_id });
    }
  }

  function confirmDecline() {
    const item = declining;
    if (!item) return;
    setDeclining(null);
    if (item.type === 'friend_request') declineFriend(item);
    else declineInvite(item);
  }

  function renderCard(item: DisplayNotification) {
    const cover = covers[item.capsule_id ?? ''];
    if (item.type === 'friend_request') {
      const name = item.actor?.display_name ?? 'Someone';
      const actorId = item.actor_id;
      return (
        <NeedsAnswerCard
          picture={<PersonPicture id={actorId ?? item.id} name={name} url={item.actor?.avatar_url} />}
          title={name}
          subtitle="Wants to be friends"
          onOpen={actorId ? () => navigation.navigate('PublicProfile', { userId: actorId }) : undefined}
          onAccept={() => acceptFriend(item)}
          onDecline={() => setDeclining(item)}
          acceptLabel={`Accept friend request from ${name}`}
          declineLabel={`Decline friend request from ${name}`}
        />
      );
    }
    const title = item.capsules?.title ?? 'A capsule';
    return (
      <NeedsAnswerCard
        picture={<CapsulePicture id={item.capsule_id ?? item.id} cover={cover} Glyph={Lock} />}
        title={title}
        subtitle={inviteSubtitle(item.capsules?.owner?.display_name)}
        onAccept={() => accept(item)}
        onDecline={() => setDeclining(item)}
        acceptLabel={`Accept invite to ${title}`}
        declineLabel="Decline invite"
      />
    );
  }

  if (!loaded && (failed || timedOut)) {
    return (
      <TabSafeArea style={styles.container}>
        <RetryPrompt
          message={failed ? "Couldn't load your alerts" : undefined}
          onRetry={() => { resetTimeout(); setFailed(false); refresh(true); }}
        />
      </TabSafeArea>
    );
  }

  const now = Date.now();
  const sections = alertSections(visible, isActionable, now);
  const canClear = visible.some(n => !isActionable(n));
  let index = 0;

  return (
    <TabSafeArea style={styles.container}>
      <View style={styles.fill}>
        <Animated.ScrollView
          style={styles.fill}
          contentContainerStyle={styles.scrollContent}
          alwaysBounceVertical
          onScroll={onScroll}
          scrollEventThrottle={16}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accentColor} />}
        >
          <Animated.View style={[styles.header, headerAnim]}>
            <ScriptTitle text="Alerts" />
            {canClear && (
              <TouchableOpacity
                onPress={markAllRead}
                hitSlop={hitSlopFor(90, 18)}
                accessibilityRole="button"
                accessibilityLabel="Mark all notifications read"
              >
                <Text style={[styles.markAllText, { color: accentColor }]} maxFontSizeMultiplier={1.3}>Mark all read</Text>
              </TouchableOpacity>
            )}
          </Animated.View>
          {!loaded ? (
            <>
              <SkeletonNotificationRow />
              <SkeletonNotificationRow />
              <SkeletonNotificationRow />
              <SkeletonNotificationRow />
            </>
          ) : sections.length === 0 ? (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Bell size={40} color="#888888" />
              </View>
              <Text style={styles.emptyText} maxFontSizeMultiplier={1.3}>You’re all caught up</Text>
              <Text style={styles.emptySubtext} maxFontSizeMultiplier={1.3}>
                Invites, opened capsules and reactions show up here.
              </Text>
            </View>
          ) : (
            // One flat list of keys, so a row changing section doesn't remount.
            <View style={styles.list}>
              {sections.flatMap(section => [
                <Text key={section.title} style={styles.heading} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
                  {section.title}
                </Text>,
                ...section.items.map(item => (
                  <AnimatedNotificationCard key={notificationKey(item)} index={index++}>
                    {isActionable(item) ? renderCard(item) : (
                      <AlertRow
                        item={item}
                        cover={covers[item.capsule_id ?? '']}
                        now={now}
                        onPress={() => open(item)}
                      />
                    )}
                  </AnimatedNotificationCard>
                )),
              ])}
            </View>
          )}
        </Animated.ScrollView>
        <Animated.View
          style={[styles.navBar, {
            opacity: scrollY.interpolate({ inputRange: [40, 54], outputRange: [0, 1], extrapolate: 'clamp' }),
          }]}
          pointerEvents={barShown ? 'auto' : 'none'}
          accessibilityElementsHidden={!barShown}
          importantForAccessibility={barShown ? 'auto' : 'no-hide-descendants'}
        >
          <Text style={styles.navTitle} maxFontSizeMultiplier={1.3}>Alerts</Text>
        </Animated.View>
      </View>
      <ConfirmModal
        visible={!!declining}
        title={declining?.type === 'friend_request' ? 'Decline this request?' : 'Decline this invite?'}
        message={declining?.type === 'friend_request'
          ? `${declining.actor?.display_name ?? 'They'} won’t be told.`
          : `You’ll need a new invite to join ${declining?.capsules?.title ?? 'this capsule'}.`}
        confirmLabel="Decline"
        destructive
        onConfirm={confirmDecline}
        onCancel={() => setDeclining(null)}
      />
    </TabSafeArea>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  fill: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    minHeight: 54, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 8,
  },
  markAllText: { fontSize: 14, fontWeight: '600' },
  navBar: {
    position: 'absolute', top: 0, left: 0, right: 0, height: 52,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#0A0A0A', borderBottomWidth: 1, borderBottomColor: '#2A2A2A',
  },
  navTitle: { fontSize: 17, fontWeight: '600', lineHeight: 22, color: '#FFFFFF' },
  // Clears the raised camera button, as Home does.
  list: { paddingBottom: 48 },
  heading: {
    fontSize: 17, fontWeight: '700', lineHeight: 22, color: '#FFFFFF',
    minHeight: 36, paddingLeft: 16, paddingTop: 10, paddingBottom: 4,
  },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 8, paddingHorizontal: 32, paddingBottom: 48 },
  emptyIcon: { marginBottom: 8 },
  emptyText: { fontSize: 24, fontWeight: '800', lineHeight: 32, color: '#FFFFFF', textAlign: 'center' },
  emptySubtext: { fontSize: 15, fontWeight: '400', lineHeight: 20, color: '#888888', textAlign: 'center', maxWidth: 260 },
});
