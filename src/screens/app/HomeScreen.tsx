import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, Animated,
  ScrollView, RefreshControl, Modal, Pressable, AppState, Platform,
} from 'react-native';
import TabSafeArea from '../../components/TabSafeArea';
import { haptics } from '../../lib/haptics';
import { toast } from '../../lib/toast';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { Ionicons } from '@expo/vector-icons';
import { AppStackParamList } from '../../types/navigation';
import { useTheme } from '../../context/ThemeContext';
import { SkeletonCard } from '../../components/Skeleton';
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
import { heroList, paletteFor, sortCapsules, trayOrder } from '../../lib/homeCapsules';
import { joinCapsuleConfirm } from '../../components/JoinCapsuleConfirm';
import HomeHeader from '../../components/home/HomeHeader';
import StatusTray from '../../components/home/StatusTray';
import NextUnlockHero from '../../components/home/NextUnlockHero';
import CapsuleRow, { ROW_GAP } from '../../components/home/CapsuleRow';
import { useNow } from '../../components/home/useNow';

function ArchivedCard({ capsule, index, onPress, onRestore }: { capsule: HomeCapsuleRow; index: number; onPress: (origin: MorphOrigin) => void; onRestore: () => void }) {
  const entrance = useEntrance(index);
  const card = useRef<any>(null);
  const shown = useRef(new Animated.Value(1)).current;
  const content = (
    <>
      <View style={styles.archivedCardInner}>
        <Ionicons name="archive-outline" size={18} color="#555555" />
        <View style={styles.archivedCardText}>
          <Text style={styles.archivedTitle} numberOfLines={1}>{capsule.title}</Text>
          <Text style={styles.archivedDate}>
            {new Date(capsule.unlock_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
          </Text>
        </View>
        <PressableScale haptic={false} scaleTo={0.9} style={styles.restoreBtn} onPress={onRestore}>
          <Text style={styles.restoreBtnText}>Restore</Text>
        </PressableScale>
      </View>
    </>
  );
  return (
    <Animated.View style={entrance}>
    <PressableScale
      ref={card}
      shown={shown}
      style={styles.archivedCard}
      onPress={() => onPress({
        node: card.current, radius: 12, colors: paletteFor(capsule.id).tile,
        icon: capsule.status === 'unlocked' ? 'opened' : capsule.unlock_mode === 'proximity' ? 'together' : 'lock',
        shown,
        veil: <View style={[StyleSheet.absoluteFill, styles.archivedSurface]} />,
        face: content,
      })}
    >
      {content}
    </PressableScale>
    </Animated.View>
  );
}

function GroupCard({ group, onPress }: { group: GroupRow; onPress: () => void }) {
  const { accentColor } = useTheme();
  return (
    <PressableScale style={styles.groupCard} onPress={onPress}>
      <Text style={styles.groupCardName} numberOfLines={1}>{group.name}</Text>
      <View style={styles.groupCardMeta}>
        <View style={[styles.groupCardBadge, { backgroundColor: `${accentColor}20` }]}>
          <Text style={[styles.groupCardBadgeText, { color: accentColor }]}>{recurrenceLabel(group.recurrence_interval)}</Text>
        </View>
        <Text style={styles.groupCardCount}>{group.memberCount} member{group.memberCount !== 1 ? 's' : ''}</Text>
      </View>
    </PressableScale>
  );
}

function GroupsSection({ groups, onCreatePress, onGroupPress }: {
  groups: GroupRow[] | null;
  onCreatePress: () => void;
  onGroupPress: (id: string) => void;
}) {
  const { accentColor } = useTheme();
  const hasGroups = groups && groups.length > 0;
  return (
    <View style={styles.groupsSection}>
      <View style={styles.groupsHeader}>
        <Text style={styles.groupsTitle}>Groups</Text>
        <PressableScale onPress={onCreatePress} hitSlop={8} style={styles.groupsAddBtn}>
          <Ionicons name="add" size={16} color={accentColor} />
          <Text style={[styles.groupsAddText, { color: accentColor }]}>New</Text>
        </PressableScale>
      </View>
      {hasGroups ? (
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
        <PressableScale style={styles.groupsEmptyPrompt} onPress={onCreatePress}>
          <Ionicons name="people-outline" size={18} color="#444444" />
          <Text style={styles.groupsEmptyText}>Create a group for recurring capsules</Text>
          <Ionicons name="chevron-forward" size={14} color="#444444" />
        </PressableScale>
      )}
    </View>
  );
}

/** Springs up when the Modal mounts it; swallows taps so they don't dismiss. */
function MenuSheet({ children }: { children: React.ReactNode }) {
  const entrance = useEntrance(0, { y: 90, scale: 1 });
  return (
    <Animated.View style={{ transform: entrance.transform }}>
      <Pressable style={styles.menuSheet} onPress={() => {}}>{children}</Pressable>
    </Animated.View>
  );
}

export default function HomeScreen() {
  const { accentColor, onAccentColor } = useTheme();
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
  // The card the menu was opened on, and what to do once the menu is gone.
  const menuOrigin = useRef<MorphOrigin | null>(null);
  const afterMenu = useRef<(() => void) | null>(null);
  const runAfterMenu = () => {
    const run = afterMenu.current;
    afterMenu.current = null;
    run?.();
  };
  const closeMenu = () => setMenuOpen(false);
  const [createOpen, setCreateOpen] = useState(false);
  // Only the first screenful springs in. Rows mounted later, by scrolling, must
  // already be there or fast scrolling shows gaps.
  const entered = useRef(false);

  const userId = sessionStore.get()?.user?.id ?? null;

  const { data: groups, refresh: refreshGroups } = useCachedFetch<(GroupRow & { memberCount: number })[]>(
    'groups',
    listMyGroups,
  );

  const { rows: allCapsules, capsules, archived, invites, ownerCovers, loading, refresh } = useHomeCapsules();
  const archivedCapsules = archived.filter(c => !restoringIds.has(c.id));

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
    if (loading) return;
    let cancelled = false;
    (async () => {
      if (!(await consumeTourPending())) return;   // read-and-clear; runs at most once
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
  }, [loading]);

  useEffect(() => {
    if (loading) return;
    const id = setTimeout(() => { entered.current = true; }, 600);
    return () => clearTimeout(id);
  }, [loading]);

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
      if (state === 'active') { refresh(true); refreshGroups(true); }
    });
    return () => sub.remove();
  }, [refresh, refreshGroups]);

  // While sitting on the list, self-refresh around the unlock moment so a
  // locked card flips to "Unlocked" without a manual refresh. Wakes ~at the
  // soonest locked (time/both) capsule's unlock_at and re-checks every 15s past
  // it (the cron flips status up to ~60s late) until it clears. Only engages
  // within 24h of an unlock — focus/AppState/pull cover longer horizons.
  useEffect(() => {
    const dueTimes = (allCapsules ?? [])
      .filter(c => c.status !== 'unlocked' && c.unlock_mode !== 'proximity')
      .map(c => new Date(c.unlock_at).getTime());
    if (dueTimes.length === 0) return;
    const untilSoonest = Math.min(...dueTimes) - Date.now();
    if (untilSoonest > 24 * 60 * 60 * 1000) return; // more than a day out
    const delay = untilSoonest > 1000 ? untilSoonest + 1000 : 15_000;
    const id = setTimeout(() => refresh(true), delay);
    return () => clearTimeout(id);
  }, [allCapsules, refresh]);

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
    closeMenu();
    haptics.light();
    supabase
      .rpc('set_capsule_archived', { p_capsule_id: capsuleId, p_archived: true })
      .then(async ({ error }) => {
        if (error) {
          toast.error("Couldn't archive the capsule — try again.");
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
          toast.error("Couldn't restore the capsule — try again.");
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
            <View style={styles.skeletons}>
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </View>
          </>
        )}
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
          {invites.length > 0 && statusTray}
          <View style={styles.empty}>
            <View style={styles.emptyArt}>
              <View style={styles.emptyArtBack}><Ionicons name="camera-outline" size={52} color="#FFFFFF" /></View>
              <View style={styles.emptyArtMid}><Ionicons name="sparkles-outline" size={52} color="#FFFFFF" /></View>
              <View style={styles.emptyArtFront}><Ionicons name="time-outline" size={64} color="#FFFFFF" /></View>
            </View>
            <Text style={styles.emptyText}>Create your first capsule</Text>
            <Text style={styles.emptySubtext}>
              Lock photos and videos in time.{'\n'}Open them together when the moment arrives.
            </Text>
            <PressableScale
              style={[styles.emptyBtn, { backgroundColor: accentColor }]}
              onPress={openCreate}
            >
              <Text style={[styles.emptyBtnText, { color: onAccentColor }]}>Create a Capsule</Text>
            </PressableScale>
          </View>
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
                  <Text style={styles.listTitle}>All capsules</Text>
                  <PressableScale
                    onPress={() => { haptics.selection(); setSort(v => (v === 'newest' ? 'soonest' : 'newest')); }}
                    haptic={false}
                    scaleTo={0.9}
                    hitSlop={12}
                    accessibilityRole="button"
                    accessibilityLabel={`Sorted by ${sort === 'newest' ? 'date created' : 'soonest'}`}
                    accessibilityHint={`Sorts by ${sort === 'newest' ? 'soonest' : 'date created'} instead`}
                  >
                    <RollingText text={sort === 'newest' ? 'Created' : 'Soonest'} style={styles.sortLabel} distance={12} align="right" />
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
                <PressableScale style={styles.archivedHeader} onPress={() => setShowArchived(v => !v)}>
                  <Ionicons name="archive-outline" size={16} color="#555555" />
                  <Text style={styles.archivedHeaderText}>Archived ({archivedCapsules.length})</Text>
                  <Ionicons name={showArchived ? 'chevron-up' : 'chevron-down'} size={16} color="#555555" />
                </PressableScale>
                {showArchived && archivedCapsules.map((c, i) => (
                  <ArchivedCard
                    key={c.id}
                    index={i}
                    capsule={c}
                    onPress={origin => openCapsule(c.id, {
                      ...origin,
                      cover: ownerCovers[c.cover_key ?? ''],
                    })}
                    onRestore={() => restoreCapsule(c.id)}
                  />
                ))}
              </View>
            )}
            </>
          }
        />
      )}

      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={closeMenu} onDismiss={runAfterMenu}>
        <Pressable style={styles.menuBackdrop} onPress={closeMenu}>
          <MenuSheet>
            {menuCapsule && (
              <>
                <Text style={styles.menuTitle} numberOfLines={1}>{menuCapsule.title}</Text>
                <PressableScale
                  style={styles.menuItem}
                  onPress={() => {
                    const id = menuCapsule.id;
                    const origin = menuOrigin.current;
                    closeMenu();
                    // The opening plays on the screen itself, so the Modal has
                    // to be gone. onDismiss is iOS only; the timer covers the rest.
                    afterMenu.current = () => {
                      if (origin) openCapsule(id, origin);
                      else navigation.navigate('CapsuleDetail', { capsuleId: id });
                    };
                    setTimeout(runAfterMenu, Platform.OS === 'ios' ? 600 : 200);
                  }}
                >
                  <Ionicons name="open-outline" size={20} color="#FFFFFF" />
                  <Text style={styles.menuItemText}>Open</Text>
                </PressableScale>
                {menuCapsule.owner_id === userId && menuCapsule.status !== 'unlocked' && (
                  <PressableScale
                    style={styles.menuItem}
                    onPress={() => {
                      const id = menuCapsule.id;
                      closeMenu();
                      navigation.navigate('EditCapsule', { capsuleId: id });
                    }}
                  >
                    <Ionicons name="create-outline" size={20} color="#FFFFFF" />
                    <Text style={styles.menuItemText}>Edit</Text>
                  </PressableScale>
                )}
                <PressableScale
                  haptic={false}
                  style={styles.menuItem}
                  onPress={() => archiveCapsule(menuCapsule.id)}
                >
                  <Ionicons name="archive-outline" size={20} color="#FFFFFF" />
                  <Text style={styles.menuItemText}>Archive</Text>
                </PressableScale>
                <PressableScale style={styles.menuCancel} onPress={closeMenu}>
                  <Text style={styles.menuCancelText}>Cancel</Text>
                </PressableScale>
              </>
            )}
          </MenuSheet>
        </Pressable>
      </Modal>

      <CreateMenu
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        onCapsule={openCreate}
        onGroup={() => navigation.navigate('CreateGroup')}
        onScan={openScanner}
      />
    </TabSafeArea>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  empty: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 16, paddingHorizontal: 40, paddingVertical: 32 },
  emptyArt: { flexDirection: 'row', marginBottom: 8 },
  emptyArtBack: { transform: [{ rotate: '-12deg' }, { translateX: 18 }, { translateY: 8 }], opacity: 0.5 },
  emptyArtMid: { transform: [{ rotate: '6deg' }], opacity: 0.7, zIndex: 1 },
  emptyArtFront: { transform: [{ rotate: '-4deg' }, { translateX: -12 }], zIndex: 2 },
  emptyText: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  emptySubtext: { fontSize: 15, color: '#888888', textAlign: 'center', lineHeight: 22 },
  emptyBtn: { marginTop: 8, backgroundColor: '#FF6B35', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 32 },
  emptyBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
  skeletons: { paddingHorizontal: 16, paddingTop: 12, gap: 12 },
  // Clears the camera button, which rises above the tab bar.
  list: { paddingTop: 12, paddingBottom: 48 },
  tray: { marginBottom: 12 },
  row: { paddingHorizontal: 16, marginBottom: ROW_GAP },
  listHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, marginTop: 18, marginBottom: 10,
  },
  listTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  sortLabel: { fontSize: 14, fontWeight: '600', color: '#888888' },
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
    backgroundColor: '#111111', borderRadius: 12,
    borderWidth: 1, borderColor: '#1E1E1E',
  },
  groupsEmptyText: { flex: 1, fontSize: 14, color: '#888888' },
  groupCard: {
    width: 140, backgroundColor: '#1A1A1A',
    borderRadius: 14, padding: 14, gap: 8,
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
    paddingVertical: 12, paddingHorizontal: 4,
  },
  archivedHeaderText: { flex: 1, fontSize: 14, color: '#888888', fontWeight: '600' },
  archivedCard: {
    backgroundColor: '#111111',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1E1E1E',
    marginBottom: 8,
  },
  // Square: the moving window rounds the corners.
  archivedSurface: { backgroundColor: '#111111' },
  archivedCardInner: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 },
  archivedCardText: { flex: 1, gap: 2 },
  archivedTitle: { fontSize: 15, fontWeight: '600', color: '#666666' },
  archivedDate: { fontSize: 12, color: '#444444' },
  restoreBtn: {
    backgroundColor: '#1A1A1A',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#2A2A2A',
  },
  restoreBtnText: { color: '#AAAAAA', fontSize: 13, fontWeight: '600' },
  menuBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  menuSheet: {
    backgroundColor: '#1A1A1A', borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingHorizontal: 20, paddingTop: 16, gap: 4,
    // Runs 40pt past the bottom edge, so the spring's overshoot shows no gap.
    paddingBottom: 76, marginBottom: -40,
  },
  menuTitle: {
    fontSize: 13, color: '#888888', fontWeight: '600',
    marginBottom: 8, paddingHorizontal: 4,
  },
  menuItem: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingVertical: 14, paddingHorizontal: 4,
  },
  menuItemText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  menuCancel: { paddingVertical: 14, alignItems: 'center', marginTop: 8 },
  menuCancelText: { color: '#888888', fontSize: 16, fontWeight: '600' },
});
