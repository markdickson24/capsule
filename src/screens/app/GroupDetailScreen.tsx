import React, { useState, useCallback, useRef } from 'react';
import { Animated, ActivityIndicator, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation, useRoute, useFocusEffect, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { reportError } from '../../lib/sentry';
import { useCachedFetch } from '../../hooks/useCachedFetch';
import { useCapsuleCovers } from '../../hooks/useCapsuleCovers';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { useBlockedUsers } from '../../hooks/useBlockedUsers';
import { useEntitlements } from '../../hooks/useEntitlements';
import { useWeekPhotos } from '../../hooks/useWeekPhotos';
import { useTheme } from '../../context/ThemeContext';
import { useNow } from '../../components/home/useNow';
import RetryPrompt from '../../components/RetryPrompt';
import PressableScale from '../../components/PressableScale';
import { capsuleMorph, type MorphOrigin } from '../../components/CapsuleMorph';
import GroupHeader from '../../components/group/GroupHeader';
import GroupTopBar from '../../components/group/GroupTopBar';
import GroupMenuSheet from '../../components/group/GroupMenuSheet';
import GroupPeopleSheet from '../../components/group/GroupPeopleSheet';
import TimelineRow, { Dot } from '../../components/group/TimelineRow';
import { DashedCard, FailedCard, JoinedLater, LapsedCard, LoadingCards, NudgeCard } from '../../components/group/TimelineCards';
import { CollectingCard, LockedCard, OpenedCard } from '../../components/group/GroupCapsuleCard';
import GroupCodeSheet from '../../components/group/GroupCodeSheet';
import WeekRow from '../../components/group/WeekRow';
import { recurrenceGate } from '../../components/group/recurrenceGate';
import {
  getGroup, getGroupMembers, deleteGroup, removeGroupMember,
  GroupRow, GroupMemberProfile,
} from '../../lib/groups';
import {
  capsuleName, metaLine, ownerFirst,
  timelineItems, TimelineCapsule, TimelineItem,
} from '../../lib/groupTimeline';
import { dayLabel, scheduleLine, timeLabel } from '../../lib/groupSchedule';
import { collectingTitle } from '../../lib/groupWeek';
import { AppStackParamList } from '../../types/navigation';

type NavProp = NativeStackNavigationProp<AppStackParamList>;
type RoutePropType = RouteProp<AppStackParamList, 'GroupDetail'>;

interface GroupCapsule extends TimelineCapsule {
  owner_id: string;
  cover_key: string | null;
}

/** An opened capsule from the schedule shows as a row of its pictures. */
const isWeek = (item: { capsule: GroupCapsule; phase: string }) => item.phase === 'opened' && item.capsule.from_schedule;

function earlierLine(interval: GroupRow['recurrence_interval']) {
  const earlier = { weekly: 'weeks', monthly: 'months', yearly: 'years', manual: 'ones' }[interval];
  return `Earlier ${earlier} stay with the people who were there.`;
}

export default function GroupDetailScreen() {
  const { accentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NavProp>();
  const { groupId, justCreated } = useRoute<RoutePropType>().params;

  const userId = sessionStore.get()?.user?.id ?? null;
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const { isPro, loading: entitlementsLoading } = useEntitlements();
  // Not persisted: gone once dismissed or once a second member joins.
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  const [nameHeight, setNameHeight] = useState(38);
  const scrollY = useRef(new Animated.Value(0)).current;

  const { data: group, loading: groupLoading, refresh: refreshGroup } = useCachedFetch<GroupRow | null>(
    `group:${groupId}`,
    () => getGroup(groupId),
  );

  const { data: members, refresh: refreshMembers } = useCachedFetch<GroupMemberProfile[]>(
    `group-members:${groupId}`,
    () => getGroupMembers(groupId),
  );
  const blockedIds = useBlockedUsers();

  const lastCapsules = useRef<GroupCapsule[] | null>(null);
  const { data: capsules, loading: capsulesLoading, refresh: refreshCapsules } = useCachedFetch<GroupCapsule[] | null>(
    `group-capsules:${groupId}`,
    async () => {
      const session = sessionStore.get();
      if (!session) return [];
      // Filtered server-side by group_id; the inner join also excludes invites
      // not yet accepted.
      const { data, error } = await supabase
        .from('capsules')
        .select('id, title, status, unlock_at, unlock_mode, unlocked_at, contribution_start_at, created_at, from_schedule, owner_id, cover_key, group_id, capsule_members!inner(joined_at)')
        .eq('group_id', groupId)
        .eq('capsule_members.user_id', session.user.id)
        .not('capsule_members.joined_at', 'is', null)
        .order('unlock_at', { ascending: false });
      if (error) {
        reportError(error, { where: 'GroupDetail.capsules' });
        // Null isn't cached, so the next visit tries again.
        return lastCapsules.current;
      }
      return (data ?? []) as unknown as GroupCapsule[];
    },
  );
  if (capsules) lastCapsules.current = capsules;

  const now = useNow(60_000);

  const isCreator = group?.created_by === userId;
  const repeats = !!group && group.recurrence_interval !== 'manual';
  const items = group ? timelineItems({
    capsules,
    group,
    now,
    viewerJoinedAt: members?.find(m => m.user_id === userId)?.joined_at ?? null,
    isOwner: isCreator,
    // Unknown entitlements are never a lapse.
    ownerLapsed: !entitlementsLoading && !isPro,
    // The unfiltered roster: a group whose only other member is blocked isn't empty.
    showNudge: !!justCreated && !nudgeDismissed && members?.length === 1,
  }) : [];

  // The capsule photos go into now: a repeating group's page is built around it.
  const collecting = repeats
    ? items.flatMap(i => (i.kind === 'capsule' && i.collecting ? [i.capsule] : []))[0]
    : undefined;
  const collectingId = collecting?.id;
  const weekIds = items.flatMap(i => (i.kind === 'capsule' && isWeek(i) ? [i.capsule.id] : []));
  const week = useWeekPhotos(weekIds, blockedIds);
  // Weeks and the big card draw their own pictures, or none.
  const covers = useCapsuleCovers(capsules?.filter(c => c.id !== collectingId && !weekIds.includes(c.id)));

  const [waiting, setWaiting] = useState<{ id: string; count: number } | null>(null);
  const loadWaiting = useCallback(async () => {
    if (!collectingId) return;
    const { data, error } = await supabase.rpc('capsule_media_count', { p_capsule_id: collectingId });
    if (error) reportError(error, { where: 'GroupDetail.waiting' });
    else if (typeof data === 'number') setWaiting({ id: collectingId, count: data });
  }, [collectingId]);
  // Again on every return: the camera is one tap away.
  useFocusEffect(useCallback(() => { loadWaiting(); }, [loadWaiting]));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    week.reload();
    await Promise.all([refreshGroup(), refreshMembers(), refreshCapsules(), loadWaiting()]);
    setRefreshing(false);
  }, [refreshGroup, refreshMembers, refreshCapsules, loadWaiting, week.reload]);

  /** Delete for the creator, leave for everyone else. */
  async function removeGroup() {
    if (!userId) return false;
    const { error } = isCreator ? await deleteGroup(groupId) : await removeGroupMember(groupId, userId);
    if (error) {
      toast.error(isCreator ? "Couldn't delete the group — try again." : "Couldn't leave the group — try again.");
      return false;
    }
    cache.invalidate('groups');
    return true;
  }

  const { timedOut, reset: resetTimeout } = useLoadingTimeout(groupLoading && !group);
  const back = () => navigation.goBack();

  if (!group) {
    return (
      <View style={styles.container}>
        {!groupLoading || timedOut ? (
          <RetryPrompt
            message={groupLoading ? undefined : 'Couldn’t load this group'}
            onRetry={() => { resetTimeout(); refreshGroup(true); }}
          />
        ) : (
          <ActivityIndicator color={accentColor} style={{ marginTop: insets.top + 100 }} />
        )}
        <GroupTopBar onBack={back} />
      </View>
    );
  }

  // Block enforcement is client-side: blocked people are left out of faces and count.
  const visibleMembers = members && ownerFirst(members.filter(m => !blockedIds.has(m.user_id)), group.created_by);
  const hasDot = (item: TimelineItem<GroupCapsule>) => 'label' in item;
  const firstDot = items.findIndex(hasDot);
  const lastDot = items.length - 1; // "Group made" or "You joined" always closes the list

  function openCapsule(id: string, origin: MorphOrigin) {
    capsuleMorph.open(id, origin, fromCard => navigation.navigate('CapsuleDetail', { capsuleId: id, fromCard }));
  }

  function nextCard(date: Date) {
    const due = !!group!.next_capsule_at && new Date(group!.next_capsule_at).getTime() <= now;
    return (
      <DashedCard
        title={capsules?.length === 0 ? 'Your first capsule' : 'Next capsule'}
        line={due ? 'Starting now. Pull down to refresh.'
          : `Starts ${dayLabel(date, now)} at ${timeLabel(date.getHours(), date.getMinutes())}`}
      />
    );
  }

  function card(item: TimelineItem<GroupCapsule>) {
    const g = group!;
    switch (item.kind) {
      case 'next':
        return item.date ? nextCard(item.date) : (
          <DashedCard
            title="Nothing starts by itself"
            line={isCreator ? 'Turn it back on in Manage group' : 'The owner paused the schedule'}
          />
        );
      case 'nudge':
        return <NudgeCard onAdd={() => setPeopleOpen(true)} onDismiss={() => setNudgeDismissed(true)} />;
      case 'lapsed':
        return <LapsedCard onUpgrade={recurrenceGate} />;
      case 'capsule': {
        const { capsule } = item;
        const onPress = (origin: MorphOrigin) => openCapsule(capsule.id, origin);
        if (capsule.id === collectingId && g.recurrence_interval !== 'manual') {
          return (
            <CollectingCard
              capsule={capsule}
              title={collectingTitle(g.recurrence_interval)}
              waiting={waiting?.id === capsule.id ? waiting.count : null}
              onPress={onPress}
            />
          );
        }
        const name = capsuleName(capsule.title, g.name, capsule.from_schedule);
        if (isWeek(item)) {
          return (
            <WeekRow
              name={name}
              photos={week.photos[capsule.id]}
              onShow={() => week.show(weekIds.indexOf(capsule.id))}
              onPress={() => navigation.navigate('CapsuleDetail', { capsuleId: capsule.id })}
            />
          );
        }
        const props = { capsule, name, cover: covers[capsule.id], onPress };
        return item.phase === 'opened'
          ? <OpenedCard {...props} label={item.label} />
          : <LockedCard {...props} />;
      }
      case 'pending':
        return capsulesLoading ? <LoadingCards /> : <FailedCard onRetry={() => refreshCapsules(true)} />;
      case 'empty':
        return <DashedCard title="No capsules yet" line="Start one to capture memories with this group." />;
      case 'joinedLater':
        return repeats
          ? <JoinedLater title={item.label} line={earlierLine(g.recurrence_interval)} />
          : <Text style={styles.earlier} maxFontSizeMultiplier={1.3}>{earlierLine(g.recurrence_interval)}</Text>;
      case 'made':
        return repeats ? <Text style={styles.made} maxFontSizeMultiplier={1.3}>{item.label}</Text> : null;
    }
  }

  // A repeating group drops the rail: a card per week, newest first. Labels stay
  // only where the card doesn't say the same itself.
  function plainRow(item: TimelineItem<GroupCapsule>) {
    const label = item.kind === 'capsule' && item.capsule.id !== collectingId && !isWeek(item) ? item.label : null;
    return (
      <View style={styles.plain}>
        {label && <Text style={styles.label} maxFontSizeMultiplier={1.2}>{label}</Text>}
        {card(item)}
      </View>
    );
  }

  const dotFor = (item: TimelineItem<GroupCapsule>): Dot | undefined => {
    if (!hasDot(item)) return undefined;
    if (item.kind === 'next') return 'next';
    if (item.kind === 'nudge' || (item.kind === 'capsule' && item.phase !== 'opened')) return 'now';
    return 'past';
  };

  // Where the name's last line passes under the buttons.
  const solidAt = 120 + nameHeight;
  const solid = scrollY.interpolate({ inputRange: [solidAt - 30, solidAt], outputRange: [0, 1], extrapolate: 'clamp' });
  const bottom = Math.max(insets.bottom, 16);

  return (
    <View style={styles.container}>
      <Animated.FlatList
        data={items}
        keyExtractor={(item: TimelineItem<GroupCapsule>) => item.key}
        renderItem={({ item, index }: { item: TimelineItem<GroupCapsule>; index: number }) => repeats ? plainRow(item) : (
          <TimelineRow
            label={'label' in item ? item.label : undefined}
            dot={dotFor(item)}
            railAbove={index > firstDot && index <= lastDot}
            railBelow={index >= firstDot && index < lastDot}
          >
            {card(item)}
          </TimelineRow>
        )}
        ListHeaderComponent={
          <GroupHeader
            groupId={group.id}
            name={group.name}
            members={visibleMembers}
            meta={metaLine(visibleMembers?.length ?? 0, group)}
            isCreator={isCreator}
            onPeople={() => setPeopleOpen(true)}
            onNameHeight={setNameHeight}
          />
        }
        contentContainerStyle={{ paddingBottom: bottom + 52 + 24 }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#FFFFFF" progressViewOffset={insets.top} />
        }
      />

      <GroupTopBar
        name={group.name}
        solid={solid}
        onBack={back}
        onCode={() => setCodeOpen(true)}
        onMore={() => setMenuOpen(true)}
      />

      <LinearGradient
        colors={['rgba(10,10,10,0)', '#0A0A0A', '#0A0A0A']}
        locations={[0, 0.4, 1]}
        style={styles.bottomFade}
        pointerEvents="none"
      />
      {/* Not until the capsules are known: the button would change under the thumb. */}
      {(!repeats || !!capsules) && (
        <PressableScale
          style={[styles.start, { bottom }]}
          onPress={() => collecting
            ? navigation.navigate('Tabs', { screen: 'Camera', params: { targetCapsuleId: collecting.id } })
            : navigation.navigate('CreateCapsule', { groupId, groupUnlockHours: group.unlock_duration_hours })}
          accessibilityRole="button"
          accessibilityLabel={collecting ? 'Add photos' : 'Start a capsule'}
        >
          <Text style={styles.startText} maxFontSizeMultiplier={1.3}>{collecting ? 'Add photos' : 'Start a capsule'}</Text>
        </PressableScale>
      )}

      <GroupMenuSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        name={group.name}
        isCreator={isCreator}
        onManage={() => navigation.navigate('ManageGroup', { groupId })}
        onRemoveGroup={removeGroup}
        onGone={back}
      />
      <GroupCodeSheet
        visible={codeOpen}
        onClose={() => setCodeOpen(false)}
        groupId={groupId}
        name={group.name}
        code={group.invite_code}
        schedule={scheduleLine(group)}
        isOwner={isCreator}
      />
      <GroupPeopleSheet
        visible={peopleOpen}
        onClose={() => setPeopleOpen(false)}
        groupId={groupId}
        creatorId={group.created_by}
        repeats={repeats}
        members={members}
        onOpenPerson={id => navigation.navigate('PublicProfile', { userId: id })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  bottomFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 128 },
  start: {
    position: 'absolute', left: 16, right: 16, height: 52, borderRadius: 26,
    backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center',
  },
  plain: { paddingHorizontal: 16, paddingBottom: 18, gap: 8 },
  label: { fontSize: 13, fontWeight: '600', color: '#888888' },
  made: { fontSize: 13, fontWeight: '500', color: '#888888', textAlign: 'center' },
  earlier: { fontSize: 13, fontWeight: '500', color: '#888888' },
  startText: { fontSize: 17, fontWeight: '700', color: '#0A0A0A' },
});
