import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, Animated,
  ScrollView, RefreshControl, AppState, Platform,
} from 'react-native';
import TabSafeArea from '../../components/TabSafeArea';
import { haptics } from '../../lib/haptics';
import { toast } from '../../lib/toast';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { AppStackParamList } from '../../types/navigation';
import { useTheme } from '../../context/ThemeContext';
import { SkeletonHome } from '../../components/Skeleton';
import RetryPrompt from '../../components/RetryPrompt';
import { useCachedFetch } from '../../hooks/useCachedFetch';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { cache } from '../../lib/cache';
import { useEntrance } from '../../lib/motion';
import PressableScale from '../../components/PressableScale';
import RollingText from '../../components/RollingText';
import { capsuleMorph, type MorphOrigin } from '../../components/CapsuleMorph';
import CreateMenu from '../../components/home/CreateMenu';
import { listMyGroups, GroupRow, recurrenceLabel } from '../../lib/groups';
import { useTour, useTourTarget, buildTourSteps } from '../../context/TourContext';
import { useOpeningHeld } from '../../components/brand/useOpeningHeld';
import { consumeTourPending, tourSeen, tourPending } from '../../lib/tourStorage';
import { evaluateReviewPrompt, requestNativeReview } from '../../lib/reviewPromptStore';
import { useHomeCapsules, type HomeCapsuleRow } from '../../hooks/useHomeCapsules';
import { useAlertPushes } from '../../hooks/useAlertPushes';
import { nextUnlockCheck } from '../../lib/unlockPoll';
import { heroList, paletteFor, rowSubtitle, sortCapsules, toHomeCapsule, trayOrder } from '../../lib/homeCapsules';
import { joinCapsuleConfirm } from '../../components/JoinCapsuleConfirm';
import HomeHeader from '../../components/home/HomeHeader';
import StatusTray from '../../components/home/StatusTray';
import NextUnlockHero from '../../components/home/NextUnlockHero';
import CapsuleRow, { ROW_GAP } from '../../components/home/CapsuleRow';
import { useNow } from '../../components/home/useNow';
import { Lock, Plus, Users } from '../../components/home/HomeIcons';
import CapsuleCover from '../../components/CapsuleCover';
import { useCapsuleCovers } from '../../hooks/useCapsuleCovers';
import type { SignedCover } from '../../lib/capsuleCover';
import { hitSlopFor, MAX_FONT_SCALE, TEXT_GREY } from '../../lib/uiTokens';
import Sheet from '../../components/capsule/Sheet';
import SheetRow, { SheetDivider } from '../../components/capsule/SheetRow';
import { useAfterClose } from '../../components/capsule/SheetAfterClose';
import { Archive, ChevronRight, Pencil } from '../../components/capsule/CapsuleIcons';
import { Eye } from '../../components/entry/EntryIcons';
import { ChevronDown, LockOpen } from '../../components/PeopleIcons';
import { ChevronUpIcon } from '../../components/OutlineIcons';

function ArchivedCard({ capsule, cover, now, index, onPress, onRestore }: {
  capsule: HomeCapsuleRow;
  cover: SignedCover | null;
  now: number;
  index: number;
  onPress: (origin: MorphOrigin) => void;
  onRestore: () => void;
}) {
  const entrance = useEntrance(index);
  const tile = useRef<View>(null);
  const shown = useRef(new Animated.Value(1)).current;
  const home = toHomeCapsule(capsule, { mediaCount: null, cover: null }, now);
  const subtitle = rowSubtitle(home, now);
  const locked = home.phase !== 'opened';
  return (
    <Animated.View style={[styles.archivedCard, entrance]}>
      <PressableScale
        scaleTo={0.97}
        style={styles.archivedMain}
        onPress={() => onPress({
          node: tile.current, radius: 12, colors: paletteFor(capsule.id).tile, cover,
          icon: home.phase === 'opened' ? 'opened' : home.phase === 'together' ? 'together' : 'lock',
          glyph: locked || !cover ? 20 : undefined, scrim: locked, shown,
        })}
        accessibilityRole="button"
        accessibilityLabel={`${capsule.title}, ${subtitle}`}
      >
        <Animated.View ref={tile} collapsable={false} style={{ opacity: shown }}>
          <CapsuleCover capsuleId={capsule.id} cover={cover} scrim={locked} style={styles.archivedTile}>
            {!locked ? (cover ? null : <LockOpen size={20} strokeWidth={2.2} />)
              : home.phase === 'together' ? <Users size={20} strokeWidth={2.2} />
              : <Lock size={20} strokeWidth={2.2} />}
          </CapsuleCover>
        </Animated.View>
        <View style={styles.archivedCardText}>
          <Text style={styles.archivedTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>{capsule.title}</Text>
          <Text style={styles.archivedDate} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>{subtitle}</Text>
        </View>
      </PressableScale>
      <PressableScale
        haptic={false}
        scaleTo={0.9}
        style={styles.restoreBtn}
        hitSlop={hitSlopFor(74, 29)}
        onPress={onRestore}
        accessibilityRole="button"
        accessibilityLabel={`Restore ${capsule.title}`}
      >
        <Text style={styles.restoreBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Restore</Text>
      </PressableScale>
    </Animated.View>
  );
}

function GroupCard({ group, onPress }: { group: GroupRow; onPress: () => void }) {
  const { accentColor } = useTheme();
  return (
    <PressableScale style={styles.groupCard} onPress={onPress} accessibilityRole="button">
      <Text style={styles.groupCardName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>{group.name}</Text>
      <View style={styles.groupCardMeta}>
        <View style={[styles.groupCardBadge, { backgroundColor: `${accentColor}20` }]}>
          <Text style={[styles.groupCardBadgeText, { color: accentColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{recurrenceLabel(group.recurrence_interval)}</Text>
        </View>
        <Text style={styles.groupCardCount} maxFontSizeMultiplier={MAX_FONT_SCALE}>{group.memberCount} {group.memberCount === 1 ? 'person' : 'people'}</Text>
      </View>
    </PressableScale>
  );
}

function GroupsSection({ groups, failed, onRetry, onCreatePress, onGroupPress }: {
  groups: GroupRow[] | null;
  failed: boolean;
  onRetry: () => void;
  onCreatePress: () => void;
  onGroupPress: (id: string) => void;
}) {
  const { accentColor } = useTheme();
  return (
    <View style={styles.groupsSection}>
      <View style={styles.groupsHeader}>
        <Text style={styles.groupsTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>Groups</Text>
        <PressableScale
          onPress={onCreatePress}
          hitSlop={hitSlopFor(47, 17)}
          style={styles.groupsAddBtn}
          accessibilityRole="button"
          accessibilityLabel="Start a new group"
        >
          <Plus size={16} color={accentColor} strokeWidth={2.2} />
          <Text style={[styles.groupsAddText, { color: accentColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>New</Text>
        </PressableScale>
      </View>
      {!groups ? (
        failed && <RetryPrompt compact message="Couldn’t load your groups" onRetry={onRetry} />
      ) : groups.length > 0 ? (
        <FlatList
          horizontal
          data={groups}
          keyExtractor={g => g.id}
          renderItem={({ item }) => (
            <GroupCard group={item} onPress={() => onGroupPress(item.id)} />
          )}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.groupsList}
        />
      ) : (
        <PressableScale style={styles.groupsEmptyPrompt} onPress={onCreatePress} accessibilityRole="button">
          <Users size={18} color={TEXT_GREY} />
          <Text style={styles.groupsEmptyText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Create a group for recurring capsules</Text>
          <ChevronRight size={14} color={TEXT_GREY} />
        </PressableScale>
      )}
    </View>
  );
}

/** Longer than Home's entrance springs take to come to rest. */
const ENTRANCE_SETTLE_MS = 1000;

export default function HomeScreen() {
  const { accentColor } = useTheme();
  const { startTour, active: tourActive } = useTour();
  const openingHeld = useOpeningHeld();
  // Set on the first Home visit after onboarding; blocks the rating ask (below).
  const reviewBlockedRef = useRef(false);
  const capsuleCardRef = useTourTarget('capsule-card');
  const scanRef = useTourTarget('home-scan');
  const navigation = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const [refreshing, setRefreshing] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [sort, setSort] = useState<'newest' | 'soonest'>('newest');
  // Capsules optimistically hidden from the Archived section while their
  // restore RPC is in flight — re-shown (with a toast) if it fails.
  const [restoringIds, setRestoringIds] = useState<Set<string>>(new Set());
  // Long-press context menu (Open / Edit / Archive) — was previously a
  // hidden, owner-only-with-no-affordance long-press straight to EditCapsule.
  // Any card can open it now; Edit only shows for the owner pre-unlock.
  const [menuCapsule, setMenuCapsule] = useState<HomeCapsuleRow | null>(null);
  // Separate from menuCapsule, so the sheet keeps its content while it fades out.
  const [menuOpen, setMenuOpen] = useState(false);
  // The card the menu was opened on.
  const menuOrigin = useRef<MorphOrigin | null>(null);
  const closeMenu = () => setMenuOpen(false);
  const { closeThen, flush } = useAfterClose(closeMenu);
  const [createOpen, setCreateOpen] = useState(false);
  // Only the first screenful springs in. Rows mounted later, by scrolling, must
  // already be there or fast scrolling shows gaps.
  const entered = useRef(false);

  const userId = sessionStore.get()?.user?.id ?? null;

  const { data: groups, failed: groupsFailed, refresh: refreshGroups } = useCachedFetch<(GroupRow & { memberCount: number })[]>(
    'groups',
    listMyGroups,
  );

  const { rows: allCapsules, capsules, archived, invites, loading, failed, refresh } = useHomeCapsules();
  // False while loading and after a failed first load.
  const ready = allCapsules !== null;
  useAlertPushes();
  const archivedCapsules = archived.filter(c => !restoringIds.has(c.id));
  const archivedCovers = useCapsuleCovers(showArchived ? archivedCapsules : null);

  // Minute resolution is enough out here; the hero runs its own faster clock
  // so a last-day countdown doesn't re-render the whole list every second.
  const now = useNow(60_000);
  const tray = useMemo(() => trayOrder(capsules, now), [capsules, now]);
  const heroes = useMemo(() => heroList(capsules, now), [capsules, now]);
  const sorted = useMemo(() => sortCapsules(capsules, sort), [capsules, sort]);

  const openCapsule = useCallback(
    (capsuleId: string, origin: MorphOrigin) =>
      capsuleMorph.open(capsuleId, origin, fromCard => navigation.navigate('CapsuleDetail', { capsuleId, fromCard })),
    [navigation],
  );
  const openMenu = useCallback((capsuleId: string, origin: MorphOrigin) => {
    const row = allCapsules?.find(c => c.id === capsuleId);
    if (!row) return;
    haptics.light();
    menuOrigin.current = origin;
    setMenuCapsule(row);
    setMenuOpen(true);
  }, [allCapsules]);
  const openCreate = () => navigation.navigate('CreateCapsule');
  const openCamera = useCallback(
    (capsuleId: string) => navigation.navigate('Tabs', { screen: 'Camera', params: { targetCapsuleId: capsuleId } }),
    [navigation],
  );
  const openScanner = () => navigation.navigate('QRScanner');

  // Fire the one-time new-user tour the first time Home loads after onboarding.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      // The tour measures the capsule card, which reads as small and low until its
      // entrance spring ends. Wait first: the pending flag holds other popups back.
      if (await tourPending()) await new Promise(r => setTimeout(r, ENTRANCE_SETTLE_MS));
      if (cancelled || !(await consumeTourPending())) return; // read-and-clear; runs at most once
      // First Home visit after onboarding: the notification prompt just showed
      // and the tour may start, so no rating ask until Home is left and re-entered.
      reviewBlockedRef.current = true;
      if (await tourSeen()) return;
      if (cancelled) return;
      // Single-shot branch pick: consumeTourPending() already cleared the flag, so
      // we choose has-capsule vs join-first from whatever's loaded right now. On the
      // cold post-onboarding load the just-created capsule is present (useCachedFetch
      // sets data + loading:false together), so this is safe in practice; a rare
      // empty warm snapshot would fall to the join-first branch and can't re-correct.
      const active = (allCapsules ?? []).filter(c => !c.archived_at);
      const cap = active[0] ?? null;
      startTour(buildTourSteps({ hasCapsule: !!cap, capsuleId: cap?.id ?? null }));
    })();
    return () => { cancelled = true; };
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => { entered.current = true; }, 600);
    return () => clearTimeout(id);
  }, [ready]);

  // Post-unlock rating ask. CapsuleDetail records each unlocked capsule the
  // user opens; arriving back on Home afterwards may open the native rating
  // sheet (eligibility + cooldown: src/lib/reviewPrompt.ts).
  // Settles for a beat first so the tour effect above has decided, and never
  // stacks on the tour or on the post-onboarding notification prompt.
  // Leaving Home ends the post-onboarding visit.
  useFocusEffect(useCallback(() => () => { reviewBlockedRef.current = false; }, []));
  useFocusEffect(useCallback(() => {
    // The system rating sheet would show above the opening animation.
    if (openingHeld || loading || !userId || !allCapsules || Platform.OS === 'web') return;
    let cancelled = false;
    const unlockedIds = allCapsules.filter(c => c.status === 'unlocked').map(c => c.id);
    const timer = setTimeout(async () => {
      const blocked = reviewBlockedRef.current || tourActive || (await tourPending());
      if (cancelled) return;
      const show = await evaluateReviewPrompt(userId, unlockedIds, blocked);
      if (!cancelled && show) await requestNativeReview();
    }, 1200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [openingHeld, loading, userId, allCapsules, tourActive]));

  const { timedOut, reset: resetTimeout } = useLoadingTimeout(loading);

  // Reconcile on app foreground: a capsule that unlocked while the app was
  // backgrounded (realtime isn't delivered then) would otherwise show locked on
  // the list until a manual pull-to-refresh.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      // Refetches invites too (useHomeCapsules subscribes), so skip them below.
      cache.invalidate('notifications');
      refresh(true, { invites: false });
      refreshGroups(true);
    });
    return () => sub.remove();
  }, [refresh, refreshGroups]);

  // While sitting on the list, self-refresh around the unlock moment so a
  // locked card flips to "Unlocked" without a manual refresh (the cron flips
  // status up to ~60s late).
  // A failed refresh leaves the rows unchanged; the tick re-arms the timer.
  const [pollTick, setPollTick] = useState(0);
  useEffect(() => {
    const delay = nextUnlockCheck(allCapsules ?? [], Date.now());
    if (delay === null) return;
    let live = true;
    const id = setTimeout(() => {
      refresh(true).then(() => { if (live) setPollTick(n => n + 1); });
    }, delay);
    return () => { live = false; clearTimeout(id); };
  }, [allCapsules, refresh, pollTick]);

  async function onRefresh() {
    setRefreshing(true);
    await Promise.all([refresh(), refreshGroups()]);
    setRefreshing(false);
  }

  // Optimistic: the card leaves the Archived section instantly (hidden
  // locally), the RPC runs in the background, and refresh() moves it into the
  // active list for real. On failure the card reappears with a toast.
  // Archive is per-member: set_capsule_archived stamps archived_at on the
  // CALLER's own capsule_members row, so this only hides/restores the capsule
  // in this user's feed — other members are unaffected. Every capsule in this
  // list is already scoped to joined membership (the underlying query filters
  // joined_at is not null), which is exactly what the RPC requires.
  function archiveCapsule(capsuleId: string) {
    supabase
      .rpc('set_capsule_archived', { p_capsule_id: capsuleId, p_archived: true })
      .then(async ({ error }) => {
        if (error) {
          toast.error("Couldn't archive the capsule. Try again.");
        } else {
          cache.invalidate('capsules', 'profile');
          await refresh();
        }
      });
  }

  function restoreCapsule(capsuleId: string) {
    haptics.light();
    setRestoringIds(prev => new Set(prev).add(capsuleId));
    supabase
      .rpc('set_capsule_archived', { p_capsule_id: capsuleId, p_archived: false })
      .then(async ({ error }) => {
        if (error) {
          toast.error("Couldn't restore the capsule. Try again.");
        } else {
          await refresh();
        }
        setRestoringIds(prev => {
          const next = new Set(prev);
          next.delete(capsuleId);
          return next;
        });
      });
  }

  const header = <HomeHeader onCreate={() => setCreateOpen(true)} onScan={openScanner} scanRef={scanRef} />;

  if (loading) {
    return (
      <TabSafeArea style={styles.container}>
        {timedOut ? (
          <RetryPrompt onRetry={() => { resetTimeout(); refresh(true); }} />
        ) : (
          <>
            {header}
            <SkeletonHome />
          </>
        )}
      </TabSafeArea>
    );
  }

  const createMenu = (
    <CreateMenu
      visible={createOpen}
      onClose={() => setCreateOpen(false)}
      onCapsule={openCreate}
      onGroup={() => navigation.navigate('CreateGroup')}
      onScan={openScanner}
    />
  );

  // Nothing to show and the query failed: never the empty state. A list last
  // known to be empty counts, since a first capsule may be what we can't load.
  if (failed && !allCapsules?.length) {
    return (
      <TabSafeArea style={styles.container}>
        {header}
        <RetryPrompt
          message="Couldn’t load your capsules"
          onRetry={() => { refresh(true); refreshGroups(true); }}
        />
        {createMenu}
      </TabSafeArea>
    );
  }

  const statusTray = (
    <StatusTray
      enter={!entered.current}
      invites={invites}
      capsules={tray}
      now={now}
      onPressInvite={id => { void joinCapsuleConfirm.request(id); }}
      onPressCapsule={openCapsule}
      onLongPressCapsule={openMenu}
    />
  );
  const groupsSection = (
    <GroupsSection
      groups={groups ?? null}
      failed={groupsFailed}
      onRetry={() => refreshGroups(true)}
      onCreatePress={() => navigation.navigate('CreateGroup')}
      onGroupPress={id => navigation.navigate('GroupDetail', { groupId: id })}
    />
  );

  return (
    <TabSafeArea style={styles.container}>
      {header}

      {capsules.length === 0 && archivedCapsules.length === 0 ? (
        <ScrollView
          contentContainerStyle={styles.emptyOuter}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accentColor} />}
        >
          {invites.length > 0 && <View style={styles.tray}>{statusTray}</View>}
          <NextUnlockHero
            first
            capsules={[]}
            onPress={openCapsule}
            onLongPress={openMenu}
            onAdd={openCamera}
            onCreate={openCreate}
          />
          {groupsSection}
        </ScrollView>
      ) : (
        <FlatList
          data={sorted}
          keyExtractor={item => item.id}
          renderItem={({ item, index }) => (
            <View style={styles.row}>
              <CapsuleRow
                capsule={item}
                now={now}
                index={index}
                enter={!entered.current}
                innerRef={index === 0 && heroes.length === 0 ? capsuleCardRef : undefined}
                onPress={openCapsule}
                onLongPress={openMenu}
              />
            </View>
          )}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accentColor} />}
          ListHeaderComponent={
            <>
              {(tray.length > 0 || invites.length > 0) && <View style={styles.tray}>{statusTray}</View>}
              <NextUnlockHero
                capsules={heroes}
                onPress={openCapsule}
                onLongPress={openMenu}
                onAdd={openCamera}
                onCreate={openCreate}
                innerRef={heroes.length > 0 ? capsuleCardRef : undefined}
              />
              {capsules.length > 0 && (
                <View style={styles.listHeader}>
                  <Text style={styles.listTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>All capsules</Text>
                  <PressableScale
                    onPress={() => { haptics.selection(); setSort(v => (v === 'newest' ? 'soonest' : 'newest')); }}
                    haptic={false}
                    scaleTo={0.9}
                    hitSlop={hitSlopFor(70, 17)}
                    style={styles.sortBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`Sorted by ${sort === 'newest' ? 'date created' : 'soonest'}`}
                    accessibilityHint={`Sorts by ${sort === 'newest' ? 'soonest' : 'date created'} instead`}
                  >
                    <RollingText text={sort === 'newest' ? 'Created' : 'Soonest'} style={styles.sortLabel} distance={12} align="right" maxFontSizeMultiplier={MAX_FONT_SCALE} />
                    <ChevronDown size={14} color={TEXT_GREY} />
                  </PressableScale>
                </View>
              )}
            </>
          }
          ListFooterComponent={
            <>
            {groupsSection}
            {archivedCapsules.length > 0 && (
              <View style={styles.archivedSection}>
                <PressableScale
                  style={styles.archivedHeader}
                  onPress={() => setShowArchived(v => !v)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showArchived }}
                >
                  <Archive size={16} color={TEXT_GREY} />
                  <Text style={styles.archivedHeaderText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Archived ({archivedCapsules.length})</Text>
                  {showArchived ? <ChevronUpIcon size={16} color={TEXT_GREY} /> : <ChevronDown size={16} color={TEXT_GREY} />}
                </PressableScale>
                {showArchived && archivedCapsules.map((c, i) => (
                  <ArchivedCard
                    key={c.id}
                    index={i}
                    capsule={c}
                    cover={archivedCovers[c.id] ?? null}
                    now={now}
                    onPress={origin => openCapsule(c.id, origin)}
                    onRestore={() => restoreCapsule(c.id)}
                  />
                ))}
              </View>
            )}
            </>
          }
        />
      )}

      <Sheet visible={menuOpen} onClose={closeMenu} onClosed={flush} title={menuCapsule?.title}>
        {menuCapsule && (
          <View>
            <SheetRow
              Icon={Eye}
              label="Open"
              chevron
              onPress={() => {
                const id = menuCapsule.id;
                const origin = menuOrigin.current;
                // The opening plays on the screen itself, so the sheet has to be gone.
                closeThen(() => {
                  if (origin) openCapsule(id, origin);
                  else navigation.navigate('CapsuleDetail', { capsuleId: id });
                });
              }}
            />
            {menuCapsule.owner_id === userId && menuCapsule.status !== 'unlocked' && (
              <>
                <SheetDivider />
                <SheetRow
                  Icon={Pencil}
                  label="Edit capsule"
                  chevron
                  onPress={() => closeThen(() => navigation.navigate('EditCapsule', { capsuleId: menuCapsule.id }))}
                />
              </>
            )}
            <SheetDivider />
            <SheetRow
              Icon={Archive}
              label="Archive"
              sub="Hides it for you only"
              onPress={() => closeThen(() => archiveCapsule(menuCapsule.id))}
            />
          </View>
        )}
      </Sheet>

      {createMenu}
    </TabSafeArea>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  // Clears the camera button, which rises above the tab bar.
  list: { paddingTop: 12, paddingBottom: 48 },
  tray: { marginBottom: 12 },
  row: { paddingHorizontal: 16, marginBottom: ROW_GAP },
  listHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, marginTop: 18, marginBottom: 10,
  },
  listTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  sortLabel: { fontSize: 14, fontWeight: '600', color: TEXT_GREY },
  emptyOuter: { flexGrow: 1, paddingTop: 12, paddingBottom: 48 },
  groupsSection: { marginTop: 14, marginBottom: 8 },
  groupsHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, marginBottom: 10,
  },
  groupsTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  groupsAddBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  groupsAddText: { fontSize: 14, fontWeight: '600' },
  groupsList: { gap: 10, paddingHorizontal: 16 },
  groupsEmptyPrompt: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: 16, paddingVertical: 14, paddingHorizontal: 16,
    backgroundColor: '#1A1A1A', borderRadius: 16,
    borderWidth: 1, borderColor: '#2A2A2A',
  },
  groupsEmptyText: { flex: 1, fontSize: 14, color: '#888888' },
  groupCard: {
    width: 140, backgroundColor: '#1A1A1A',
    borderRadius: 16, padding: 14, gap: 8,
    borderWidth: 1, borderColor: '#2A2A2A',
  },
  groupCardName: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  groupCardMeta: { gap: 4 },
  groupCardBadge: { alignSelf: 'flex-start', borderRadius: 6, paddingVertical: 2, paddingHorizontal: 6 },
  groupCardBadgeText: { fontSize: 11, fontWeight: '700' },
  groupCardCount: { fontSize: 11, color: '#888888' },
  archivedSection: { marginTop: 8, marginHorizontal: 16 },
  archivedHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingVertical: 12, paddingHorizontal: 4, minHeight: 44,
  },
  archivedHeaderText: { flex: 1, fontSize: 14, color: '#888888', fontWeight: '600' },
  archivedCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: ROW_GAP,
    paddingTop: 10, paddingBottom: 10, paddingLeft: 10, paddingRight: 14,
    backgroundColor: '#1A1A1A', borderRadius: 16, borderWidth: 1, borderColor: '#2A2A2A',
  },
  archivedMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  archivedTile: { width: 56, height: 56, borderRadius: 12 },
  archivedCardText: { flex: 1, minWidth: 0, gap: 4 },
  archivedTitle: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  archivedDate: { fontSize: 13, fontWeight: '600', color: TEXT_GREY },
  restoreBtn: {
    backgroundColor: '#1A1A1A',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#2A2A2A',
  },
  restoreBtnText: { color: '#AAAAAA', fontSize: 13, fontWeight: '600' },
});
