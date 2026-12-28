import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  Animated, AppState, Platform, RefreshControl, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as VideoThumbnails from 'expo-video-thumbnails';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { randomUUID } from '../../lib/uuid';
import { uploadQueue } from '../../lib/uploadQueue';
import UploadTiles from '../../components/upload/UploadTiles';
import { endCapsuleLiveActivity } from '../../hooks/useLiveActivities';
import { toast } from '../../lib/toast';
import { cache } from '../../lib/cache';
import { haptics } from '../../lib/haptics';
import { reportError } from '../../lib/sentry';
import { blockStore } from '../../lib/blocks';
import { canExport, capsuleCap, GROUP_FULL_MESSAGE, unsyncedPlan } from '../../lib/tierLimits';
import { canModerate, earlyLookBanner, isEarlyLook } from '../../lib/earlyLook';
import { removeGroupPerson, removeGroupPhoto } from '../../lib/moderateGroup';
import { chunk } from '../../../supabase/functions/_shared/paging';
import { pickMedia } from '../../lib/pickMedia';
import { proGateHit } from '../../lib/proGate';
import { presentPaywall } from '../../lib/purchases';
import { exportCapsule, isExportSupported } from '../../lib/exportCapsule';
import { exportFiles, exportLeftOut } from '../../lib/exportRun';
import { mergeCapsuleUpdate } from '../../lib/mergeCapsuleUpdate';
import { recordUnlockedView } from '../../lib/reviewPromptStore';
import { capsuleQuery, signForExport, signMedia } from '../../lib/capsuleFetch';
import { judgeLoad, markAnswered, markUnlocked, newLoadOrder, photosStale, startLoad } from '../../lib/capsuleLoad';
import { paletteFor } from '../../lib/homeCapsules';
import { heroButtonsTop, heroHeight, heroStatsTop } from '../../lib/capsuleHero';
import { chipText, createFlipQueue, dayAndTime, FlipQueue, gridHeading, mainAction, visibleTiles } from '../../lib/capsuleScreen';
import { pickAndUploadCover, removeCover, signCover, SignedCover } from '../../lib/capsuleCover';
import type { Person } from '../../lib/capsulePeople';
import { reduceMotion } from '../../lib/motion';
import { useUploadTasks } from '../../hooks/useUploadTasks';
import { useBlockedUsers } from '../../hooks/useBlockedUsers';
import { useEntitlements } from '../../hooks/useEntitlements';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { useCapsuleAwards } from '../../hooks/useCapsuleAwards';
import { useTheme } from '../../context/ThemeContext';
import { useTour, useTourTarget } from '../../context/TourContext';
import { Capsule } from '../../types/database';
import { AppStackParamList, PendingMedia } from '../../types/navigation';
import { capsuleMorph } from '../../components/CapsuleMorph';
import Enter, { Late } from '../../components/Enter';
import RollingText from '../../components/RollingText';
import LoadingBrand from '../../components/LoadingBrand';
import ProgressBar from '../../components/ProgressBar';
import PressableScale from '../../components/PressableScale';
import ConfirmModal from '../../components/ConfirmModal';
import ExportProgressModal from '../../components/ExportProgressModal';
import DefaultAwardsCard from '../../components/DefaultAwardsCard';
import RetryPrompt from '../../components/RetryPrompt';
import SkeletonBox from '../../components/Skeleton';
import { CapsuleLook } from '../../components/capsule/HeroImage';
import { HeroBackdrop, HeroTitle } from '../../components/capsule/CapsuleHero';
import CapsuleCountdown from '../../components/capsule/CapsuleCountdown';
import CapsuleStats from '../../components/capsule/CapsuleStats';
import CapsuleActions from '../../components/capsule/CapsuleActions';
import CapsuleGrid, { GridTile } from '../../components/capsule/CapsuleGrid';
import CapsuleSkeleton, {
  BUTTONS_BELOW_STATS, BUTTON_SIZE, GRID_GAP, HEADING_GAP, HEADING_HEIGHT,
} from '../../components/capsule/CapsuleSkeleton';
import CheckInCard, { CHECKIN_WINDOW_MS } from '../../components/capsule/CheckInCard';
import MediaViewerModal, { MediaItem, MEDIA_CACHE_TTL, Moderation } from '../../components/capsule/MediaViewer';
import MediaGalleryModal from '../../components/capsule/MediaGallery';
import AwardsSheet from '../../components/capsule/AwardsSheet';
import CapsuleMenuSheet from '../../components/capsule/CapsuleMenuSheet';
import PeopleSheet from '../../components/capsule/PeopleSheet';
import ShareMenu from '../../components/capsule/ShareMenu';
import InviteSheet, { shareInviteLink } from '../../components/capsule/InviteSheet';
import Sheet from '../../components/capsule/Sheet';
import SheetRow, { SheetDivider } from '../../components/capsule/SheetRow';
import { useAfterClose } from '../../components/capsule/SheetAfterClose';
import { Camera, ChevronLeft, Close, ImageIcon, More, Sparkle, Users } from '../../components/capsule/CapsuleIcons';
import { ChevronDown } from '../../components/PeopleIcons';
import { Eye } from '../../components/entry/EntryIcons';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import { isLiveActivitySupported, startLiveActivity, endLiveActivity } from '../../../modules/expo-live-activity';
import { liveActivityStartConfig, planActivity, type DesiredActivity, type LiveActivityCapsuleRow } from '../../lib/liveActivityPlan';
import { sharedOwnerCover } from '../../lib/sharedCovers';
import ShareStoryModal from '../../components/share/ShareStoryModal';
import { openedLabel, StoryAward, StoryPhoto, waitFor, waitWords } from '../../lib/storyShare';
import { playbackOrder, reachedPage, reliveAction, ReliveState, resumeIndex, TITLE } from '../../lib/relive';
import { readRelive, writeRelive } from '../../lib/reliveStore';
import RelivePlayer from '../../components/relive/RelivePlayer';

type Props = NativeStackScreenProps<AppStackParamList, 'CapsuleDetail'>;

type CapsuleRow = Capsule & {
  cover_key?: string | null;
  unlocked_at?: string | null;
  owner?: { subscription_tier: string | null } | null;
  from_schedule?: boolean;
  group_id?: string | null;
  /** Null for someone in the capsule but not in its group (RLS). */
  group?: {
    created_by: string;
    name: string;
    owner_early_look: boolean;
    member_limit: number | null;
    photo_limit: number | null;
  } | null;
};

type MemberRow = {
  user_id: string;
  role: string;
  joined_at: string | null;
  /** This member's personal archive flag — archive is per-member, not capsule-global. */
  archived_at: string | null;
  /** Last proximity check-in time (null = never); check-ins expire after 10 min. */
  checkin_at: string | null;
  /** Per-device Live Activity override for this member (null = inherit capsules.live_activity_enabled). */
  live_activity_override?: boolean | null;
  users: { display_name: string; avatar_url: string | null } | null;
};

/** Longest flip (260ms) plus slack before the reveal's tiles drop their faces. */
const FLIP_TAIL_MS = 400;

const TOP_BAR = '#0A0A0A';
// Tall enough for a finger without the two heading actions overlapping.
const HEADING_SLOP = { top: 14, bottom: 14, left: 8, right: 8 };
const LOAD_FAILED = "Couldn't load this capsule.";
const GONE = "This capsule isn't available anymore. It may have been deleted, or you were removed from it.";

export default function CapsuleDetailScreen({ route, navigation }: Props) {
  const { accentColor } = useTheme();
  const { capsuleId, justCreated, fromCard } = route.params;
  const insets = useSafeAreaInsets();
  const { width, height: windowHeight } = useWindowDimensions();
  const statsTop = heroStatsTop(insets.top);
  const [capsule, setCapsule] = useState<CapsuleRow | null>(null);
  const capsuleRef = useRef<CapsuleRow | null>(null);
  capsuleRef.current = capsule;
  // Last-applied status, so applyCapsule() can tell a live active→unlocked
  // transition (drive the reveal) from simply opening an already-unlocked
  // capsule. null until the first capsule is applied this mount.
  const prevStatusRef = useRef<string | null>(null);
  const loadOrder = useRef(newLoadOrder()).current;
  const photoOrder = useRef(newLoadOrder()).current;
  // One report per outage, not one per 15s poll.
  const loadReported = useRef(false);
  const [members, setMembers] = useState<MemberRow[]>([]);
  // Post-create invite nudge (UX.md 2.2): a brand-new capsule with just its
  // owner is a failed core loop. Only on the landing that immediately follows
  // creation (route param, not persisted), and only until dismissed.
  const [inviteNudgeDismissed, setInviteNudgeDismissed] = useState(false);
  // Post-unlock Pro upsell (monetization-strategy.md §"Show the paywall at the
  // moment of success"): a dismissible card, never during the reveal itself.
  // Dismissal persists per capsule. Native-only and Pro-gated below.
  const { isPro, loading: entitlementsLoading } = useEntitlements();
  const [proNudgeDismissed, setProNudgeDismissed] = useState(true); // hidden until the async read resolves
  const proNudgeAtStart = useRef<boolean | null>(null);
  // Relive it: how far this person got, tagged with whose and which capsule so
  // a late or old read is never shown.
  const [relive, setRelive] = useState<{ key: string; state: ReliveState } | null>(null);
  const reliveKeyRef = useRef('');
  // Frozen at the tap, so saving progress doesn't move the player. startPage is
  // null while the photos are still on their way.
  const [play, setPlay] = useState<{ resume: boolean; startPage: number | null; visible: boolean } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState({ done: 0, total: 0 });
  // Set true by the export modal's Cancel; exportCapsule polls it per file boundary.
  const cancelExportRef = useRef(false);
  // Monotonic write-generation guard for handleToggleLiveActivity: two
  // in-flight toggle writes can resolve out of order over the network, and only
  // the latest one may restore or invalidate. Mirrors uploadQueue.ts.
  const liveActivityGenRef = useRef(0);
  const [photos, setPhotos] = useState<MediaItem[]>([]);
  // False while the photo list is known to be out of date (the reveal), so the
  // grid keeps its tiles in place until the pictures arrive.
  const [photosLoaded, setPhotosLoaded] = useState(false);
  const [mediaCount, setMediaCount] = useState(0);
  const mediaCountRef = useRef(0);
  mediaCountRef.current = mediaCount;
  const [myCount, setMyCount] = useState<number | null>(null);
  const [lockedAwards, setLockedAwards] = useState<number | null>(null);
  const [signedCover, setSignedCover] = useState<SignedCover | null>(null);
  // The card's photo is stale once the cover is changed or removed here.
  const coverTouched = useRef(false);
  const [activeMediaIndex, setActiveMediaIndex] = useState<number | null>(null);
  const [showGallery, setShowGallery] = useState(false);
  const [oldestFirst, setOldestFirst] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(loading);
  const countdownTourRef = useTourTarget('capsule-countdown');
  const addMediaTourRef = useTourTarget('capsule-add-media');
  const inviteTourRef = useTourTarget('capsule-invite');
  const awardsTourRef = useTourTarget('capsule-awards');
  // 'transient' only with nothing on screen; 'gone' replaces whatever is there.
  const [failure, setFailure] = useState<'transient' | 'gone' | null>(null);
  const [currentUserId, setCurrentUserId] = useState('');

  // Sheets stay rendered and are toggled, so iOS reports their dismissal.
  const [showMenu, setShowMenu] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [inviteQR, setInviteQR] = useState(false);
  const [showAwards, setShowAwards] = useState(false);
  const [showDefaults, setShowDefaults] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showShare, setShowShare] = useState(false);
  // What is being shared to a story: the capsule (no award) or an award. Kept
  // after closing, so the screen animates out with the same card.
  const [story, setStory] = useState<{ award: StoryAward | null } | null>(null);
  const [storyVisible, setStoryVisible] = useState(false);
  const closeStory = useCallback(() => setStoryVisible(false), []);
  const [shareAnchor, setShareAnchor] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const shareRef = useRef<View>(null);
  const closeAdd = useCallback(() => setShowAdd(false), []);
  const { closeThen: closeAddThen, flush: flushAdd } = useAfterClose(closeAdd);

  // Optimistic uploads: the background queue owns all upload state. This screen
  // just reflects the queue.
  const uploadTasks = useUploadTasks(capsuleId);
  const uploading = uploadTasks.some(t => t.status === 'uploading');
  const uploadProgress = uploadQueue.getProgress(capsuleId);
  const prevTaskCountRef = useRef(0);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // The tour measures its targets as they appear, so they must not be moving.
  const { active: tourActive } = useTour();
  // Re-render once when the start date passes, to open uploads.
  const [, setStartTick] = useState(0);

  // The reveal. `revealed` stays true for this visit; `flip` only while tiles turn.
  const [revealed, setRevealed] = useState(false);
  const [flip, setFlip] = useState<FlipQueue | null>(null);
  const flipRef = useRef<FlipQueue | null>(null);
  const flipDoneRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    flipRef.current?.cancel();
    if (flipDoneRef.current) clearTimeout(flipDoneRef.current);
  }, []);

  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollYRef = useRef(0);
  const onScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    { useNativeDriver: true, listener: (e: any) => { scrollYRef.current = e.nativeEvent.contentOffset.y; } },
  ), [scrollY]);
  const [headerHeight, setHeaderHeight] = useState(statsTop + BUTTONS_BELOW_STATS + BUTTON_SIZE + HEADING_GAP + HEADING_HEIGHT + GRID_GAP);
  const headerHeightRef = useRef(headerHeight);
  headerHeightRef.current = headerHeight;

  // Opened from a card on Home: CapsuleMorph does the moving and this screen
  // appears under it. Any custom animation stops iOS's swipe-back from tracking
  // the finger, so once it's open it's back to 'default'.
  const [cardLook] = useState<CapsuleLook | null>(() => (fromCard ? capsuleMorph.look(capsuleId) : null));
  useEffect(() => {
    if (!fromCard) return;
    const id = setTimeout(() => navigation.setOptions({ animation: 'default' }), 400);
    return () => clearTimeout(id);
  }, [navigation, fromCard]);
  const closingRef = useRef(false);
  const lookRef = useRef<CapsuleLook | null>(cardLook);
  function goBack() {
    if (closingRef.current) return;
    closingRef.current = !!fromCard && capsuleMorph.close(capsuleId, lookRef.current, () => navigation.goBack());
    // The native screen needs the new animation before it's removed.
    if (closingRef.current) navigation.setOptions({ animation: 'none' });
    else navigation.goBack();
  }

  const opened = capsule?.status === 'unlocked';
  const joinedCount = members.filter(m => m.joined_at !== null).length;
  const awards = useCapsuleAwards({
    capsuleId,
    opened,
    closesAt: (capsule as any)?.superlative_voting_closes_at ?? null,
    finalizedAt: (capsule as any)?.superlative_voting_finalized_at ?? null,
    memberCount: joinedCount,
  });

  async function onRefresh() {
    setRefreshing(true);
    // force=true — pull-to-refresh must see other members' uploads too,
    // which our own cache.invalidate calls wouldn't know about.
    const [loaded] = await Promise.all([load(), fetchPhotos(true).catch(() => {}), refreshAwardsCount()]);
    setRefreshing(false);
    if (!loaded) toast.error("Couldn't refresh. Pull down to try again.");
  }

  // The locked screen's "awards" number; once opened the awards hook has it.
  async function refreshAwardsCount() {
    const data = await capsuleQuery('awards', capsuleId).catch(() => null);
    if (data) setLockedAwards(data.categories.filter(c => c.status === 'live' || c.is_default).length);
  }

  // Load the per-capsule Pro-nudge dismissal flag. Starts hidden (true) and
  // only reveals the nudge if this capsule hasn't been dismissed before.
  async function readProNudge() {
    const v = await AsyncStorage.getItem(`cap_pro_nudge_dismissed:${capsuleId}`).catch(() => null);
    setProNudgeDismissed(v === '1');
  }

  // Read before the first paint too, so the main button never changes on screen.
  async function readReliveState() {
    const uid = sessionStore.get()?.user.id;
    if (!uid) return;
    const key = `${uid}:${capsuleId}`;
    reliveKeyRef.current = key;
    const state = await readRelive(uid, capsuleId);
    if (reliveKeyRef.current === key) setRelive({ key, state });
  }

  // Opening an unlocked capsule is what arms the post-unlock rating ask on
  // the next Home visit (src/lib/reviewPrompt.ts). Idempotent per capsule.
  const capsuleStatus = capsule?.status;
  useEffect(() => {
    const uid = sessionStore.get()?.user.id;
    if (capsuleStatus === 'unlocked' && uid) recordUnlockedView(uid, capsuleId);
  }, [capsuleStatus, capsuleId]);

  function dismissProNudge() {
    setProNudgeDismissed(true);
    AsyncStorage.setItem(`cap_pro_nudge_dismissed:${capsuleId}`, '1').catch(() => {});
  }

  // Re-filter media when the user's block list changes (e.g. after blocking
  // someone on their profile and returning here). Skips the initial run.
  const blockedIds = useBlockedUsers();
  const firstBlockRun = useRef(true);
  useEffect(() => {
    if (firstBlockRun.current) { firstBlockRun.current = false; return; }
    fetchPhotos();
  }, [blockedIds]);

  async function confirmDelete() {
    setDeleting(true);
    // Storage first, rows second: storage.protect_delete() blocks deleting
    // storage.objects from SQL, and the Storage API only lets the capsule's
    // owner delete its files, which nobody is once the row is gone.
    //
    // The key list comes from a SECURITY DEFINER RPC because the media SELECT
    // policy hides rows from the owner while the capsule is locked in surprise
    // mode, so a client-side select would return zero rows (BUGS.md #1).
    try {
      const { data: keys, error: keysErr } = await supabase.rpc('capsule_storage_keys', {
        p_capsule_id: capsuleId,
      });
      if (keysErr) throw new Error(keysErr.message);
      for (const part of chunk(keys ?? [], 1000)) {
        const { error: rmErr } = await supabase.storage.from('capsule-media').remove(part);
        if (rmErr) throw new Error(rmErr.message);
      }
    } catch (e) {
      // Best-effort: a leftover file is invisible to everyone, but a capsule that
      // won't delete is a user-facing problem. Proceed and report.
      reportError(e, { where: 'CapsuleDetail.confirmDelete.storage', extra: { capsuleId } });
    }

    const { error: deleteErr } = await supabase.rpc('delete_capsule_with_storage', {
      p_capsule_id: capsuleId,
    });
    setDeleting(false);
    if (deleteErr) {
      setShowDeleteConfirm(false);
      toast.error("Couldn't delete the capsule. Try again.");
      return;
    }

    void endCapsuleLiveActivity(capsuleId);
    setShowDeleteConfirm(false);
    cache.invalidate('capsules', 'profile');
    navigation.reset({ index: 0, routes: [{ name: 'Tabs' }] });
  }

  /** `onRows` runs once the number of items is known, before their URLs are signed. */
  async function fetchPhotos(force = false, onRows?: () => void) {
    let gen = startLoad(photoOrder);
    // A stale answer changes nothing, but whoever waits on the rows still hears.
    const dropped = () => {
      if (!photosStale(photoOrder, gen)) return false;
      onRows?.();
      return true;
    };
    capsuleQuery('mine', capsuleId, force)
      .then(({ data, error }) => {
        if (typeof data === 'number') setMyCount(data);
        else if (error) reportError(error, { where: 'CapsuleDetail.myMediaCount', extra: { capsuleId } });
      });

    // Cache the media row list itself (not just the signed URLs derived from
    // it) so a cache hit skips the DB read entirely. Short TTL since new
    // uploads should show up reasonably fast; force=true (pull-to-refresh)
    // always bypasses it, since another member's upload wouldn't trigger our
    // local cache.invalidate.
    const mediaCacheKey = `media:${capsuleId}`;
    let mediaData = force ? null : cache.get<any[]>(mediaCacheKey, MEDIA_CACHE_TTL);
    // Cached rows are as old as the last answer: a forced fetch still running wins.
    if (mediaData) gen = photoOrder.applied;
    // Alongside the rows, not after them: a locked capsule always needs it.
    const total = mediaData?.length ? null : capsuleQuery('count', capsuleId, force);
    if (!mediaData) {
      const { data, error } = await capsuleQuery('media', capsuleId, force);
      if (dropped()) return;
      if (error) {
        // What is on screen stays. Nothing is cached, so the next fetch asks again.
        reportError(error, { where: 'CapsuleDetail.media', extra: { capsuleId } });
        toast.error('Couldn’t load the photos. Pull down to try again.');
        const count = await total;
        if (dropped()) return;
        if (typeof count?.data === 'number') setMediaCount(count.data);
        onRows?.();
        return;
      }
      mediaData = data ?? [];
      cache.set(mediaCacheKey, mediaData);
    }

    // Zero rows is ambiguous (see below), so the count is waited for first.
    const count = mediaData.length > 0 ? null : await total;
    if (dropped()) return;
    markAnswered(photoOrder, gen);

    if (mediaData.length > 0) {
      // Rows are readable, so the row count itself IS the true count — no
      // need for the RPC round-trip.
      setMediaCount(mediaData.length);
    } else {
      // Zero rows is ambiguous: genuinely empty, or RLS is hiding them
      // (locked surprise-mode capsule, owner included). Waited for, so the
      // screen never says "Nothing sealed yet" first.
      if (typeof count?.data === 'number') setMediaCount(count.data);
    }

    onRows?.();

    // Hide media uploaded by users this person has blocked.
    const visibleMedia = mediaData.filter((m: any) => !blockStore.has(m.uploader_id));
    if (visibleMedia.length === 0) { setPhotos([]); setPhotosLoaded(true); return; }

    // Reuse cached signed URLs (valid 1 hour; cache TTL 50 min).
    // Batch main + alt keys in one call to halve round-trips.
    const urlCacheKey = `signedUrls:${capsuleId}`;
    const URL_TTL = 50 * 60 * 1000;
    const mainKeys = visibleMedia.map((m: any) => m.storage_key as string);
    const altKeys = visibleMedia.map((m: any) => m.alt_storage_key as string | null).filter(Boolean) as string[];
    const thumbKeys = visibleMedia.map((m: any) => m.thumbnail_key as string | null).filter(Boolean) as string[];
    const allKeysToSign = [...mainKeys, ...altKeys, ...thumbKeys];

    let signedUrlMap = cache.get<Record<string, string>>(urlCacheKey, URL_TTL);
    if (!signedUrlMap || allKeysToSign.some(k => !signedUrlMap![k])) {
      signedUrlMap = await signMedia(allKeysToSign);
      if (photosStale(photoOrder, gen)) return;
      cache.set(urlCacheKey, signedUrlMap);
    }

    const items: MediaItem[] = visibleMedia.map((m: any) => {
      const signedUrl = signedUrlMap![m.storage_key] ?? '';
      // Upload-time thumbnail (see uploadQueue.runTask): a small JPEG made from
      // the local file, shown as-is. Deliberately NOT routed through Supabase's
      // render API — that bills per distinct origin image (100/month on Pro).
      // Rows without one fall back: photos to the full-size image (expo-image
      // downsamples on decode), videos to the on-device frame loop below.
      const uploadedThumbUrl = m.thumbnail_key ? signedUrlMap![m.thumbnail_key] : undefined;
      return {
        id: m.id,
        storage_key: m.storage_key,
        uploader_id: m.uploader_id,
        uploaded_at: m.uploaded_at,
        taken_at: m.taken_at,
        mediaType: m.media_type,
        signedUrl,
        thumbSignedUrl: m.media_type === 'photo' ? uploadedThumbUrl : undefined,
        thumbnailUri: m.media_type === 'video' ? uploadedThumbUrl : undefined,
        altSignedUrl: m.alt_storage_key ? signedUrlMap![m.alt_storage_key] : undefined,
        altStorageKey: m.alt_storage_key ?? undefined,
        thumbnailKey: m.thumbnail_key ?? undefined,
        caption: m.caption ?? null,
      };
    });

    setPhotos(items);
    setPhotosLoaded(true);

    // Fallback for videos uploaded before thumbnail_key existed: generate
    // from the remote signedUrl on-device, memoized per media id. Native only —
    // matches the limitation of VideoThumbnails.getThumbnailAsync.
    if (Platform.OS !== 'web') {
      for (const item of items) {
        if (item.mediaType === 'video' && item.signedUrl && !item.thumbnailUri) {
          const thumbCacheKey = `videoThumb:${item.id}`;
          // Longer TTL than the default 15min — the generated frame is a
          // local file with no server-side expiry.
          const cachedThumb = cache.get<string>(thumbCacheKey, 6 * 60 * 60 * 1000);
          if (cachedThumb) {
            setPhotos(prev => prev.map(p => p.id === item.id ? { ...p, thumbnailUri: cachedThumb } : p));
            continue;
          }
          VideoThumbnails.getThumbnailAsync(item.signedUrl, { time: 0 })
            .then(({ uri }) => {
              cache.set(thumbCacheKey, uri);
              setPhotos(prev => prev.map(p => p.id === item.id ? { ...p, thumbnailUri: uri } : p));
            })
            .catch(() => {});
        }
      }
    }
  }

  /** The capsule unlocked while open: nothing moves, the locked tiles turn over. */
  function startReveal(flipTiles: boolean) {
    if (reduceMotion()) return;
    setRevealed(true);
    haptics.success();
    if (!flipTiles) return;
    const total = mediaCountRef.current;
    const visible = visibleTiles(total, width, headerHeightRef.current, scrollYRef.current, windowHeight);
    flipRef.current?.cancel();
    const queue = createFlipQueue(total, visible, {
      // Long enough for the media rows to arrive before a tile gives up waiting.
      patience: 5000,
      onDone: () => { flipDoneRef.current = setTimeout(() => setFlip(null), FLIP_TAIL_MS); },
    });
    flipRef.current = queue;
    setFlip(queue);
  }

  // Apply a freshly-fetched capsule row and, if it JUST transitioned to
  // unlocked while this screen was open, run the reveal + media refresh.
  // Detecting the transition on ANY refetch (not only via the realtime event)
  // is what makes unlock reliable when that event is missed — app backgrounded
  // at the unlock minute, socket dropped, cron lag, etc.
  // `live`: the unlock was just announced (realtime, or our own claim), so
  // anything already in flight may have been answered from before it.
  function applyCapsule(fresh: CapsuleRow, live = false) {
    const was = prevStatusRef.current;
    const justUnlocked = fresh.status === 'unlocked' && was !== 'unlocked';
    if (live && fresh.status === 'unlocked') markUnlocked(loadOrder);
    prevStatusRef.current = fresh.status;
    // A realtime `postgres_changes` UPDATE payload is the bare `capsules` row —
    // it cannot carry the `owner` embed that only load()'s own `.select()`
    // fetches. Merge, so the previously fetched owner (and so the tier) stays.
    const before = capsuleRef.current;
    setCapsule(prev => mergeCapsuleUpdate(prev as any, fresh as any) as unknown as CapsuleRow);
    // `was` is null when the announcement beat the first load: nothing to reveal,
    // but the photos still have to be asked for again.
    if (justUnlocked && (was !== null || live)) {
      // An owner without surprise mode already sees the photos: nothing to turn.
      const me = sessionStore.get()?.user.id ?? '';
      // Nor does an early look owner.
      const sawPhotos = !!before && ((before.owner_id === me && !before.owner_preview_locked) || isEarlyLook(before, me));
      if (was !== null) {
        startReveal(!sawPhotos);
        if (!sawPhotos) setPhotosLoaded(false);
      }
      // Surprise-mode owners couldn't read media rows pre-unlock (RLS), so a
      // cached "empty" media list must not survive past unlock.
      cache.invalidate(`signedUrls:${capsuleId}`, `media:${capsuleId}`);
      markUnlocked(photoOrder);
      fetchPhotos(true);
    }
  }

  /** Deleted, or this person was removed. */
  function showGone() {
    setFailure('gone');
    capsuleRef.current = null;
    prevStatusRef.current = null;
    setCapsule(null);
    setMembers([]);
    // Photo fetches still running must not bring anything back.
    photoOrder.staleUpTo = photoOrder.started;
    setPhotos([]);
    setPhotosLoaded(false);
    setMediaCount(0);
    setActiveMediaIndex(null);
    setShowGallery(false);
    cache.invalidate(`capsule:${capsuleId}`, `media:${capsuleId}`, `signedUrls:${capsuleId}`, 'capsules');
  }

  function loadFailed(error: unknown) {
    if (!capsuleRef.current) setFailure(f => f ?? 'transient');
    if (loadReported.current) return;
    loadReported.current = true;
    reportError(error, { where: 'CapsuleDetail.load', extra: { capsuleId } });
  }

  /** False when it failed for a reason worth trying again. Never rejects. */
  async function load(): Promise<boolean> {
    const gen = startLoad(loadOrder);
    setCurrentUserId(sessionStore.get()?.user.id ?? '');

    try {
      // fetchPhotos() only needs capsuleId, so it runs in the same wave instead
      // of being awaited afterward.
      const [[capsuleRes, membersRes]] = await Promise.all([
        capsuleQuery('core', capsuleId),
        // The rest of it fills the grid in place.
        new Promise<void>((resolve, reject) => { fetchPhotos(false, resolve).then(resolve, reject); }),
      ]);

      const gone = capsuleRes.error?.code === 'PGRST116';
      const row = capsuleRes.error ? null : capsuleRes.data as unknown as CapsuleRow;
      const verdict = judgeLoad(loadOrder, gen, row?.status ?? null);
      if (verdict === 'drop') return true;
      if (verdict === 'reload') return load();

      if (gone) {
        markAnswered(loadOrder, gen);
        showGone();
        return true;
      }
      if (row) {
        markAnswered(loadOrder, gen);
        setFailure(null);
        applyCapsule(row);
      }
      if (membersRes.data) setMembers(membersRes.data as unknown as MemberRow[]);

      const error = capsuleRes.error ?? membersRes.error;
      if (error) {
        loadFailed(error);
        return false;
      }
      loadReported.current = false;
      cache.set(`capsule:${capsuleId}`, { capsule: row, members: membersRes.data });
      return true;
    } catch (e) {
      if (gen < loadOrder.applied) return true;
      loadFailed(e);
      return false;
    }
  }

  useEffect(() => {
    setCurrentUserId(sessionStore.get()?.user.id ?? '');
    const cached = cache.get<{ capsule: any; members: any }>(`capsule:${capsuleId}`);
    if (cached) {
      if (cached.capsule) { setCapsule(cached.capsule); prevStatusRef.current = cached.capsule.status; }
      if (cached.members) setMembers(cached.members as MemberRow[]);
      Promise.all([readProNudge(), readReliveState()]).then(() => setLoading(false));
      load();
    } else {
      Promise.all([load(), readProNudge(), readReliveState()]).finally(() => setLoading(false));
    }
    refreshAwardsCount();
  }, [capsuleId]);

  // `capsule:${capsuleId}` has no cache.subscribe here: ManageMembersScreen
  // invalidates it on success, but this screen only reads it on mount.
  // Re-fetch on every focus after the first so navigating back picks up changes.
  const hasFocusedOnceRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }
      load();
    }, [capsuleId])
  );

  useEffect(() => {
    // Channel name must be unique PER MOUNT, not just per capsule: supabase-js
    // reuses realtime channels by topic, so when the same capsule's screen is
    // mounted twice the second mount would grab the first's subscribed channel
    // and `.on()` throws — on iOS 26 that escalated into a native crash (see
    // CLAUDE.md "Native Patches").
    const channel = supabase
      .channel(`capsule-${capsuleId}-${randomUUID()}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'capsules', filter: `id=eq.${capsuleId}` },
        (payload) => {
          applyCapsule(payload.new as CapsuleRow, true);
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [capsuleId]);

  // Fallbacks for a MISSED realtime unlock: realtime events aren't delivered
  // while the app is backgrounded, and a dropped socket won't replay them.
  // 1) On app foreground, refetch — catches a capsule that flipped while away.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') load();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capsuleId]);

  // 2) While foregrounded and still locked (time/both mode), poll toward the
  //    unlock moment and briefly past it until the server confirms the flip.
  useEffect(() => {
    if (!capsule || capsule.status === 'unlocked' || capsule.unlock_mode === 'proximity') return;
    let id: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const schedule = () => {
      if (cancelled) return;
      const untilUnlock = new Date(capsule.unlock_at).getTime() - Date.now();
      // Wake ~at unlock time if it's ahead; otherwise re-check every 15s, or
      // every minute once it's long past (a 'both' capsule can wait for days).
      const delay = untilUnlock > 1000 ? untilUnlock + 1000 : untilUnlock > -5 * 60_000 ? 15_000 : 60_000;
      id = setTimeout(() => { tick().finally(schedule); }, Math.min(delay, 23 * 60 * 60 * 1000));
    };
    // Once the moment has arrived, ask the server to do the flip now instead of
    // waiting for the cron's next tick. claim_capsule_unlock re-checks
    // unlock_at against the SERVER clock, so this can't open anything early.
    // 'time' mode only — 'both' still needs everyone present (check_in's job).
    const tick = async () => {
      const due = new Date(capsule.unlock_at).getTime() <= Date.now();
      if (due && capsule.status === 'active' && capsule.unlock_mode === 'time') {
        const { data: newStatus, error } = await supabase.rpc('claim_capsule_unlock', {
          p_capsule_id: capsuleId,
        });
        // Not user-facing: the cron is still coming.
        if (error) reportError(error, { where: 'CapsuleDetail.claimUnlock', extra: { capsuleId } });
        else if (newStatus === 'unlocked') {
          // Reveal straight off the RPC result, not the realtime echo.
          applyCapsule({ ...capsule, status: 'unlocked' }, true);
          return;
        }
      }
      await load();
    };
    schedule();
    return () => { cancelled = true; clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capsule?.status, capsule?.unlock_at, capsule?.unlock_mode]);

  // A queue task finishing (success removes it; dismiss too) means there may
  // be a fresh media row — the queue already invalidated this capsule's
  // caches, so fetchPhotos reads through to the DB.
  useEffect(() => {
    if (uploadTasks.length < prevTaskCountRef.current) {
      fetchPhotos();
    }
    prevTaskCountRef.current = uploadTasks.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadTasks.length]);

  // A photo the viewer can't see (blocked uploader) never loads: don't let the
  // reveal wait for it.
  useEffect(() => {
    if (!flip || !photosLoaded) return;
    for (let i = photos.length; i < mediaCountRef.current; i++) flip.ready(i);
  }, [flip, photosLoaded]);

  const coverKey = capsule?.cover_key ?? null;
  useEffect(() => {
    if (!coverKey) { setSignedCover(null); return; }
    let live = true;
    signCover(coverKey)
      .then(c => { if (live && c) setSignedCover(c); })
      .catch(err => reportError(err, { where: 'CapsuleDetail.signCover', extra: { capsuleId } }));
    return () => { live = false; };
  }, [coverKey]);

  const isOwner = !!capsule && capsule.owner_id === currentUserId;
  // Owner's subscription tier, embedded via the capsules.owner_id FK — drives
  // Pro-tier limit enforcement. Falls back to 'free' when the embed is absent.
  const ownerTier: string = capsule?.owner?.subscription_tier ?? 'free';
  // Set when I may have Pro that the server's caps don't count yet.
  const plan = unsyncedPlan(ownerTier, isOwner, isPro, entitlementsLoading);
  // Just bought: the webhook usually lands within a minute, so look again.
  useEffect(() => {
    if (plan !== 'syncing') return;
    const ids = [5_000, 20_000, 60_000].map(ms => setTimeout(load, ms));
    return () => ids.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);
  const myMember = members.find(m => m.user_id === currentUserId);
  const myRole = myMember?.role ?? null;
  const isJoined = myMember?.joined_at != null;
  // Surprise mode: even the owner is locked out of previewing until unlock,
  // except in a group with early look.
  const earlyLook = isEarlyLook(capsule, currentUserId);
  const canSeePhotos = opened || earlyLook || (isOwner && !!capsule && !capsule.owner_preview_locked);
  const contributionLocked = capsule?.contribution_lock_at
    ? new Date(capsule.contribution_lock_at) <= new Date()
    : false;
  // Unlike contributionLocked (owner-exempt, by design), the start-date gate
  // applies to everyone including the owner: the event hasn't happened yet.
  const notStartedYet = capsule?.contribution_start_at
    ? new Date(capsule.contribution_start_at) > new Date()
    : false;
  const canUpload = !!capsule && !notStartedYet && (isOwner || (myRole === 'contributor' && !contributionLocked));

  // The toggle shows exactly when the sync would run a card (a proximity
  // capsule without a lock date has no deadline, so none; nor has one I archived).
  const liveActivity = capsule && isJoined && !myMember?.archived_at
    ? planActivity({ ...capsule, role: myRole, live_activity_override: null } as unknown as LiveActivityCapsuleRow, new Date())
    : null;
  const liveActivityShown = isLiveActivitySupported() && !!liveActivity;
  const liveActivityOn =
    myMember?.live_activity_override ?? (capsule as any)?.live_activity_enabled ?? false;

  async function startCard(activity: DesiredActivity, generation: number) {
    const coverFile = await sharedOwnerCover(currentUserId, activity);
    // Switched off again while the cover was downloading.
    if (liveActivityGenRef.current !== generation) return;
    await startLiveActivity(liveActivityStartConfig(
      activity,
      { photoCount: mediaCount, memberCount: joinedCount, coverFile },
      accentColor,
    ));
  }

  // Writes the caller's own per-member override. This is the single choke
  // point for the setting, so a tier gate could later be added here alone.
  async function handleToggleLiveActivity(next: boolean) {
    if (!currentUserId || !capsule) return;
    const previous = myMember?.live_activity_override ?? null;

    // Optimistic — snapshot, apply, write, restore + toast on failure.
    setMembers(prev =>
      prev.map(m => (m.user_id === currentUserId ? { ...m, live_activity_override: next } : m))
    );

    // Turning it off should clear the card now, not at the next reconcile.
    if (!next) {
      endLiveActivity(capsuleId, true).catch(err =>
        reportError(err, { where: 'CapsuleDetail.endLiveActivity' })
      );
    }

    // Snapshot the write generation: a superseded write's result must not
    // clobber the newer intent. Mirrors uploadQueue.ts's cacheGeneration.
    const myGeneration = ++liveActivityGenRef.current;

    // Turning it on should show the card now. Fire-and-forget, same as OFF.
    if (next && liveActivity) {
      startCard(liveActivity, myGeneration).catch(err =>
        reportError(err, { where: 'CapsuleDetail.startLiveActivity' })
      );
    }

    const { error } = await supabase
      .from('capsule_members')
      // Only live_activity_override is written: capsule_members UPDATE is
      // column-granted.
      .update({ live_activity_override: next })
      .eq('capsule_id', capsuleId)
      .eq('user_id', currentUserId);

    if (liveActivityGenRef.current !== myGeneration) {
      if (error) reportError(error, { where: 'CapsuleDetail.handleToggleLiveActivity.superseded' });
      return;
    }

    if (error) {
      setMembers(prev =>
        prev.map(m => (m.user_id === currentUserId ? { ...m, live_activity_override: previous } : m))
      );
      toast.error("Couldn't save that. Try again.");
      return;
    }

    cache.invalidate(`capsule:${capsuleId}`);
  }

  async function handleExport() {
    if (exporting) return;
    if (!canExport(ownerTier, isOwner, isPro, entitlementsLoading)) {
      proGateHit({
        currentUserIsHost: true,
        title: 'Export your capsule',
        ownerMessage: 'Upgrade to Capsule Pro to download this whole capsule as a zip.',
        guestMessage: '',
      });
      return;
    }
    const files = exportFiles(photos);
    if (files.length === 0) { toast.error('Nothing to export yet.'); return; }
    cancelExportRef.current = false;
    setExportProgress({ done: 0, total: files.length });
    setExporting(true);
    try {
      const { missing } = await exportCapsule({
        title: capsule?.title ?? '',
        files,
        sign: signForExport,
        onProgress: (done, total) => setExportProgress({ done, total }),
        shouldCancel: () => cancelExportRef.current,
      });
      const leftOut = exportLeftOut(missing);
      if (leftOut) toast.error(leftOut);
    } catch (e: any) {
      // A user-initiated cancel (see EXPORT_CANCELLED) isn't a failure.
      if (e?.message === 'export-cancelled') {
        toast.show('Export canceled.');
      } else {
        toast.error(e?.message ? `Export failed: ${e.message}` : 'Export failed. Try again.');
      }
    } finally {
      setExporting(false);
    }
  }

  // Archive is per-member and reversible. Leave immediately, archive in the
  // background; success offers Undo, failure surfaces on the global toast.
  function handleArchive() {
    const wasArchived = !!myMember?.archived_at;
    const nextArchived = !wasArchived;
    haptics.light();
    navigation.goBack();
    supabase.rpc('set_capsule_archived', {
      p_capsule_id: capsuleId,
      p_archived: nextArchived,
    }).then(({ error }) => {
      if (error) {
        toast.error(nextArchived
          ? "Couldn't archive the capsule. Try again."
          : "Couldn't restore the capsule. Try again.");
        return;
      }
      if (nextArchived) void endCapsuleLiveActivity(capsuleId);
      cache.invalidate('capsules', 'profile');
      toast.show(nextArchived ? 'Archived' : 'Restored', {
        label: 'Undo',
        onPress: () => {
          supabase.rpc('set_capsule_archived', {
            p_capsule_id: capsuleId,
            p_archived: wasArchived,
          }).then(({ error: undoError }) => {
            if (undoError) {
              toast.error("Couldn't undo. Try again.");
            } else {
              if (wasArchived) void endCapsuleLiveActivity(capsuleId);
              cache.invalidate('capsules', 'profile');
              toast.show(wasArchived ? 'Archived' : 'Restored');
            }
          });
        },
      });
    });
  }

  async function changeCover() {
    try {
      const result = await pickAndUploadCover(capsuleId, coverKey);
      if (!result) return;
      coverTouched.current = true;
      setSignedCover({ url: result.localUri, cacheKey: result.key });
      setCapsule(prev => prev && { ...prev, cover_key: result.key });
      load();
    } catch (e: any) {
      toast.error(e?.message ?? "Couldn't save the cover. Try again.");
    }
  }

  async function handleRemoveCover() {
    if (!coverKey) return;
    try {
      await removeCover(capsuleId, coverKey);
      coverTouched.current = true;
      setSignedCover(null);
      setCapsule(prev => prev && { ...prev, cover_key: null });
      load();
    } catch (e: any) {
      toast.error(e?.message ?? "Couldn't remove the cover. Try again.");
    }
  }

  function shareLink() {
    return shareInviteLink(capsuleId, capsule?.title ?? '', opened);
  }

  // Route picks through the same Preview carousel camera/share uploads use —
  // per-item captions and the shared resize pipeline. targetCapsuleId
  // preselects (not locks) this capsule. Videos are offered too (GAPS.md #1).
  function goToPreview(media: PendingMedia[]) {
    if (media.length === 0) return;
    // Pro gate: this screen only ever targets its own capsule, so the whole
    // batch is blocked up front. Keyed off the OWNER's tier — see proGateHit.
    const limit = capsuleCap(capsule, 'photosPerCapsule');
    if (limit && mediaCount + media.length > limit.cap) {
      // No upgrade lifts a group's limit or Pro's own.
      if (limit.fromGroup || ownerTier === 'pro') { toast.error(GROUP_FULL_MESSAGE); return; }
      const photoCap = limit.cap;
      proGateHit({
        currentUserIsHost: isOwner,
        guestMessage: `This capsule is full. Free capsules hold up to ${photoCap} photos.`,
        title: 'This capsule is full',
        ownerMessage: 'Capsule Pro raises the limit to 1000 photos.',
        plan,
      });
      return;
    }
    navigation.navigate('Preview', {
      media,
      source: 'camera',
      targetCapsuleId: capsuleId,
    });
  }

  async function pickFromLibrary() {
    const media = await pickMedia('CapsuleDetail.pickFromLibrary');
    // Over-cap videos pass through to Preview, where the length gate + trim
    // sheet handle them.
    if (media) goToPreview(media);
  }

  // "Open Camera" routes to the in-app camera (the product surface), with this
  // capsule preselected.
  function openInAppCamera() {
    navigation.navigate('Tabs', {
      screen: 'Camera',
      // The camera's list has no opened capsules, so it needs the name from here.
      params: { targetCapsuleId: capsuleId, openedTitle: capsule?.status === 'unlocked' ? capsule.title : undefined },
    });
  }

  function openInvite(qr: boolean) {
    if (!isOwner && !isJoined) { toast.error('Join the capsule to invite people.'); return; }
    setInviteQR(qr);
    setShowInvite(true);
  }

  function openShare() {
    let measured = false;
    shareRef.current?.measureInWindow?.((x, y, w, h) => {
      measured = true;
      setShareAnchor({ x, y, width: w, height: h });
      setShowShare(true);
    });
    // Measuring is synchronous on the New Architecture; if it can't, still open.
    if (!measured) {
      setShareAnchor(prev => prev ?? { x: width - 68, y: statsTop + BUTTONS_BELOW_STATS, width: BUTTON_SIZE, height: BUTTON_SIZE });
      setShowShare(true);
    }
  }

  const phase = awards.phase;
  const normalAction = mainAction({ opened, canUpload, notStarted: notStartedYet, role: myRole, phase, noAwards: awards.empty });

  // ── Relive it ───────────────────────────────────────────────────────────
  // Opened only: never an early look or preview owner.
  const reliveKey = `${currentUserId}:${capsuleId}`;
  const reliveState = opened && relive?.key === reliveKey ? relive.state : null;
  const reliveItems = useMemo(() => (opened ? playbackOrder(photos) : []), [photos, opened]);
  // Before the list is in, the count decides, so the vote button doesn't flash.
  const hasMemories = photosLoaded ? photos.length > 0 : mediaCount > 0;
  let reliveMain = reliveState && hasMemories
    ? reliveAction(reliveState, photosLoaded ? reliveItems : [{ id: '' }])
    : null;
  // How far along needs the list itself.
  if (reliveMain && !photosLoaded) reliveMain = { ...reliveMain, detail: undefined };
  const action = reliveMain ?? normalAction;

  function startPageFor(resume: boolean) {
    const at = resume && reliveState ? resumeIndex(reliveState, reliveItems) : null;
    return at ?? TITLE;
  }

  function openRelive(resume: boolean) {
    setPlay({ resume, startPage: photosLoaded ? startPageFor(resume) : null, visible: true });
  }

  const otherModal = showMenu || showPeople || showInvite || showAwards || showDefaults || showAdd
    || showShare || storyVisible || showGallery || activeMediaIndex !== null || showDeleteConfirm || exporting;
  // A tap that is still waiting for the photos opens them once they're in,
  // unless the person has moved on to something else by then.
  useEffect(() => {
    if (!play || play.startPage !== null) return;
    if (otherModal || (photosLoaded && (!reliveItems.length || !navigation.isFocused()))) setPlay(null);
    else if (photosLoaded) setPlay({ ...play, startPage: startPageFor(play.resume) });
  }, [play, photosLoaded, otherModal]);

  function savePage(page: number) {
    setRelive(prev => {
      if (prev?.key !== reliveKey) return prev;
      const state = reachedPage(prev.state, page, reliveItems);
      if (state === prev.state) return prev;
      writeRelive(currentUserId, capsuleId, state);
      return { key: reliveKey, state };
    });
  }

  function runNormalAction() {
    if (normalAction.kind === 'add') setShowAdd(true);
    else if (normalAction.kind === 'vote' || normalAction.kind === 'winners' || normalAction.kind === 'suggest') setShowAwards(true);
  }

  function onMain() {
    if (action.kind === 'relive') openRelive(true);
    else runNormalAction();
  }

  // `photos` stays newest first. The grid, gallery and viewer all go by position,
  // so every one of them takes this list instead.
  const ordered = useMemo(() => (oldestFirst ? [...photos].reverse() : photos), [photos, oldestFirst]);
  const tiles = useMemo<GridTile[]>(() => (canSeePhotos && photosLoaded ? ordered.map(p => {
    const uri = p.mediaType === 'video' ? p.thumbnailUri : (p.thumbSignedUrl ?? p.signedUrl);
    return {
      id: p.id,
      uri: uri || undefined,
      // Keyed by storage path, never the signed URL, so the disk cache survives
      // re-signing; `:thumb`/`:full` as in the viewer. A locally generated
      // video frame needs no key.
      cacheKey: p.mediaType === 'video'
        ? (uri?.startsWith('http') ? `${p.storage_key}:thumb` : undefined)
        : `${p.storage_key}:${p.thumbSignedUrl ? 'thumb' : 'full'}`,
      isVideo: p.mediaType === 'video',
    };
  }) : []), [ordered, canSeePhotos, photosLoaded]);
  const gridCount = !capsule ? 0 : canSeePhotos && photosLoaded ? photos.length : mediaCount;

  const onPressTile = useCallback((index: number) => setActiveMediaIndex(index), []);
  const hasPhotos = useRef(false);
  hasPhotos.current = canSeePhotos && photos.length > 0;
  const openGallery = useCallback(() => { if (hasPhotos.current) setShowGallery(true); }, []);

  // ── Share to story ──────────────────────────────────────────────────────
  // Opened only, never on who can see the photos: an early look or preview
  // owner must not post a locked capsule.
  const storyPhotos = useMemo<StoryPhoto[]>(() => (opened && Platform.OS !== 'web' ? photos
    .filter(p => p.mediaType === 'photo' && !!p.signedUrl)
    .map(p => ({
      id: p.id,
      uploaderId: p.uploader_id,
      url: p.signedUrl,
      cacheKey: `${p.storage_key}:full`,
      thumbUrl: p.thumbSignedUrl ?? p.signedUrl,
      thumbCacheKey: `${p.storage_key}:${p.thumbSignedUrl ? 'thumb' : 'full'}`,
    })) : []), [photos, opened]);
  const canShareStory = storyPhotos.length > 0;
  const storyDetails = useMemo(() => capsule && {
    title: capsule.title,
    photos: storyPhotos.length,
    people: joinedCount,
    opened: openedLabel(capsule, Date.now()),
  }, [capsule, storyPhotos.length, joinedCount]);
  const storyWords = useMemo(() => capsule && waitWords(waitFor(capsule)), [capsule]);
  const storyNameOf = useCallback(
    (userId: string) => members.find(m => m.user_id === userId)?.users?.display_name ?? null,
    [members],
  );
  function openStory(award: StoryAward | null) {
    setStory({ award });
    setStoryVisible(true);
  }

  // ── Hero ────────────────────────────────────────────────────────────────
  const firstShot = photos.find(p => p.mediaType === 'photo') ?? photos[0];
  const firstShotUrl = firstShot?.mediaType === 'video' ? firstShot.thumbnailUri : firstShot?.signedUrl;
  const cardCover = coverTouched.current ? null : cardLook?.cover ?? null;
  // Keep the card's photo: swapping it after landing would be a visible jump.
  const cover = !capsule ? cardCover
    // The card's copy of the cover, unless it has been replaced since.
    : coverKey ? (cardCover && (!signedCover || cardCover.cacheKey === signedCover.cacheKey) ? cardCover : signedCover)
    : opened ? (cardCover ?? (firstShotUrl
      ? { url: firstShotUrl, cacheKey: firstShot!.mediaType === 'photo' ? `${firstShot!.storage_key}:full` : undefined }
      : null))
    : null;
  const look: CapsuleLook | null = capsule || cardLook
    ? { colors: paletteFor(capsuleId).hero, icon: opened ? 'opened' : 'lock', cover }
    : null;
  lookRef.current = look;
  const lockedLook = capsule ? !opened : !!cardLook && cardLook.icon !== 'opened';

  const heroLayer = (
    <Animated.View
      key="hero"
      style={[styles.heroLayer, {
        transform: [{ translateY: scrollY.interpolate({ inputRange: [0, 1], outputRange: [0, -1], extrapolateLeft: 'clamp' }) }],
      }]}
      onLayout={() => capsuleMorph.arrived()}
      pointerEvents="none"
    >
      {look
        ? <HeroBackdrop look={look} width={width} height={heroHeight(insets.top)} locked={lockedLook} revealing={revealed} />
        : <SkeletonBox width={width} height={heroHeight(insets.top)} borderRadius={0} />}
    </Animated.View>
  );

  const buttonsTop = heroButtonsTop(insets.top);
  const backButton = (
    <PressableScale
      style={[styles.topButton, { top: buttonsTop, left: 16 }]}
      scaleTo={0.9}
      onPress={goBack}
      accessibilityRole="button"
      accessibilityLabel="Back"
    >
      <ChevronLeft size={20} color="#FFFFFF" strokeWidth={2} />
    </PressableScale>
  );

  function retry() {
    setFailure(null);
    setLoading(true);
    resetTimeout();
    load().finally(() => setLoading(false));
  }

  if (loading) {
    return (
      <View style={styles.container}>
        {heroLayer}
        {timedOut ? (
          <View style={{ paddingTop: statsTop }}>
            <RetryPrompt onRetry={() => { resetTimeout(); load().finally(() => setLoading(false)); }} />
          </View>
        ) : (
          <Late after={cardLook ? 600 : 0}>
            <CapsuleSkeleton statsTop={statsTop} width={width} />
          </Late>
        )}
        {backButton}
      </View>
    );
  }

  if (failure === 'gone' || !capsule) {
    return (
      <View style={styles.container}>
        {failure === 'gone'
          ? <Text style={[styles.errorText, { marginTop: buttonsTop + 90 }]}>{GONE}</Text>
          : <RetryPrompt message={LOAD_FAILED} onRetry={retry} />}
        {backButton}
      </View>
    );
  }

  const openedAt = capsule.unlocked_at ?? (capsule.unlock_mode === 'proximity' ? null : capsule.unlock_at);
  const chip = chipText({
    opened, openedAt, notStarted: notStartedYet, surprise: capsule.owner_preview_locked && !earlyLook, now: Date.now(),
  });
  const heading = gridHeading({ opened, count: gridCount, mine: myCount });
  const awardsCount = opened ? awards.awardsCount ?? lockedAwards : lockedAwards;
  const showMore = isOwner || isJoined || liveActivityShown;
  const showInviteNudge = !!justCreated && !inviteNudgeDismissed && members.length === 1;
  // !entitlementsLoading: don't pitch Pro to someone whose tier we haven't
  // resolved. !revealed: nothing may move during the reveal.
  const proNudgeDue = Platform.OS !== 'web' && isOwner && !entitlementsLoading && !isPro && opened
    && !proNudgeDismissed && !revealed;
  // Settled as the screen first appears: turning up later would push the photos down.
  proNudgeAtStart.current ??= proNudgeDue;
  const showProNudge = proNudgeDue && proNudgeAtStart.current;
  const uploadTiles = canSeePhotos ? uploadTasks : uploadTasks.filter(t => t.status === 'failed');

  const people: Person[] = members.map(m => ({
    id: m.user_id,
    name: m.users?.display_name ?? 'Someone',
    avatarUrl: m.users?.avatar_url ?? null,
    role: m.role as Person['role'],
    joined: m.joined_at !== null,
    checkedIn: !opened && capsule.unlock_mode !== 'time' && !!m.checkin_at
      && Date.now() - new Date(m.checkin_at).getTime() < CHECKIN_WINDOW_MS,
    pro: m.role === 'owner' && ownerTier === 'pro',
  }));
  const memberLimit = capsuleCap(capsule, 'membersPerCapsule');
  // A group's own limit is never named.
  const memberCap = memberLimit && !memberLimit.fromGroup ? memberLimit.cap : Infinity;

  const header = (
    <View onLayout={e => setHeaderHeight(e.nativeEvent.layout.height)}>
      <Enter enabled={!tourActive}>
        <View style={{ height: statsTop + BUTTONS_BELOW_STATS + BUTTON_SIZE }}>
          <View style={[styles.titleArea, { height: statsTop - 16 }]} pointerEvents="box-none">
            <HeroTitle
              opened={opened}
              revealing={revealed}
              chip={chip}
              title={capsule.title}
              onReplay={reliveState?.watched && hasMemories ? () => openRelive(false) : undefined}
              countdownRef={countdownTourRef}
              countdown={(
                <CapsuleCountdown
                  mode={capsule.unlock_mode}
                  startAt={capsule.contribution_start_at}
                  createdAt={(capsule as any).created_at ?? null}
                  unlockAt={capsule.unlock_at}
                  onStarted={() => setStartTick(t => t + 1)}
                />
              )}
            />
          </View>
          <View style={[styles.band, { top: statsTop }]}>
            <CapsuleStats
              memories={mediaCount}
              people={joinedCount}
              awards={awardsCount}
              onPeople={() => setShowPeople(true)}
              // Locked, the tour sends owners here to change the default awards.
              onAwards={opened ? () => setShowAwards(true) : isOwner ? () => setShowDefaults(true) : undefined}
              awardsRef={awardsTourRef}
            />
          </View>
          <View style={[styles.band, { top: statsTop + BUTTONS_BELOW_STATS }]}>
            <CapsuleActions
              action={action}
              second={opened ? 'share' : 'qr'}
              onMain={onMain}
              onInvite={() => openInvite(false)}
              onSecond={opened ? openShare : () => openInvite(true)}
              mainRef={addMediaTourRef}
              inviteRef={inviteTourRef}
              secondRef={shareRef}
            />
          </View>
        </View>

      {!opened && capsule.unlock_mode !== 'time' && (
        <View style={styles.extra}>
          <CheckInCard
            capsuleId={capsuleId}
            accentColor={accentColor}
            dateGate={capsule.unlock_mode === 'both' && new Date(capsule.unlock_at) > new Date()}
            alone={joinedCount === 1}
            initialCheckedIn={
              !!myMember?.checkin_at &&
              Date.now() - new Date(myMember.checkin_at).getTime() < CHECKIN_WINDOW_MS
            }
            onCheckedIn={load}
          />
        </View>
      )}

      {uploadTasks.length > 0 && (
        <View style={styles.extra}>
          {canSeePhotos && uploading ? (
            <View style={styles.progress}>
              <View style={styles.progressRow}>
                <LoadingBrand size="small" color={accentColor} />
                <Text style={styles.muted} maxFontSizeMultiplier={MAX_FONT_SCALE}>Uploading {uploadProgress.done}/{uploadProgress.total}…</Text>
              </View>
              <ProgressBar
                progress={uploadProgress.total > 0 ? uploadProgress.done / uploadProgress.total : 0}
                color={accentColor}
              />
            </View>
          ) : !canSeePhotos && uploading ? (
            <Text style={styles.muted} maxFontSizeMultiplier={MAX_FONT_SCALE}>{uploadTasks.filter(t => t.status === 'uploading').length} uploading…</Text>
          ) : null}
        </View>
      )}
      {/* Outside that block: an open sheet has to outlive its last task. */}
      <UploadTiles tasks={uploadTiles} />

      {showInviteNudge && (
        <Nudge
          Icon={Users}
          title="Invite people"
          sub="Add friends so they can add photos too."
          button="Invite"
          accent={accentColor}
          onPress={() => openInvite(false)}
          onDismiss={() => setInviteNudgeDismissed(true)}
          dismissLabel="Dismiss invite prompt"
        />
      )}

      {showProNudge && (
        <Nudge
          Icon={Sparkle}
          title="Capsule Pro"
          sub="Longer videos and unlimited capsules."
          button="Get Pro"
          accent={accentColor}
          // The paywall is a sheet of its own: drop a Relive tap still waiting.
          onPress={() => { setPlay(null); presentPaywall(); }}
          onDismiss={dismissProNudge}
          dismissLabel="Dismiss Pro upgrade prompt"
        />
      )}

      {earlyLook && (
        <View style={[styles.extra, styles.earlyLook]}>
          <Eye size={18} color={accentColor} />
          <Text style={styles.earlyLookText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{earlyLookBanner(capsule.unlock_at, Date.now())}</Text>
        </View>
      )}

      {capsule.description ? <Text style={[styles.extra, styles.description]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{capsule.description}</Text> : null}

      <View style={styles.heading}>
        <Text style={styles.headingTitle} numberOfLines={1} maxFontSizeMultiplier={1.3} accessibilityRole="header">
          {heading.title}
        </Text>
        <View style={styles.headingRight}>
          {opened && canUpload && action.kind !== 'add' && (
            <PressableScale onPress={() => setShowAdd(true)} hitSlop={HEADING_SLOP} accessibilityRole="button" accessibilityLabel="Add photos">
              <Text style={styles.headingAction} maxFontSizeMultiplier={1.3}>Add photos</Text>
            </PressableScale>
          )}
          {opened && gridCount > 1 ? (
            <PressableScale
              onPress={() => { haptics.selection(); setOldestFirst(v => !v); }}
              haptic={false}
              scaleTo={0.9}
              hitSlop={HEADING_SLOP}
              style={styles.sort}
              accessibilityRole="button"
              accessibilityLabel={`Sorted by ${oldestFirst ? 'oldest' : 'newest'}`}
              accessibilityHint={`Sorts by ${oldestFirst ? 'newest' : 'oldest'} instead`}
            >
              <RollingText text={oldestFirst ? 'Oldest' : 'Newest'} style={styles.headingDetail} distance={12} align="right" maxFontSizeMultiplier={1.3} />
              <ChevronDown size={14} color="#888888" />
            </PressableScale>
          ) : heading.detail ? (
            <Text style={styles.headingDetail} maxFontSizeMultiplier={1.3}>{heading.detail}</Text>
          ) : null}
        </View>
      </View>
      </Enter>
    </View>
  );

  /** Takes removed items off the screen at once, then reads the truth back. */
  function dropMedia(gone: (p: MediaItem) => boolean) {
    const count = photos.filter(gone).length;
    setPhotos(prev => prev.filter(p => !gone(p)));
    setMediaCount(n => Math.max(0, n - count));
    fetchPhotos(true);
  }

  const moderation: Moderation | undefined = canModerate(capsule, currentUserId) ? {
    early: earlyLook,
    groupName: capsule.group!.name,
    uploader: id => people.find(p => p.id === id),
    removePhoto: item => removeGroupPhoto({
      id: item.id,
      capsule_id: capsuleId,
      storage_key: item.storage_key,
      alt_storage_key: item.altStorageKey,
      thumbnail_key: item.thumbnailKey,
    }),
    photoRemoved: id => dropMedia(p => p.id === id),
    // Only while it is collecting.
    removePerson: earlyLook ? userId => removeGroupPerson(capsule.group_id!, capsuleId, userId) : undefined,
    personRemoved: userId => {
      dropMedia(p => p.uploader_id === userId);
      load();
    },
  } : undefined;

  // Rendered inside MediaGalleryModal or AwardsSheet while one of those is up,
  // at the top level otherwise. RN on iOS presents a Modal from the view
  // controller that owns its host view, so a top-level viewer would present
  // from a controller that is already presenting — refused, and never retried.
  const viewer = activeMediaIndex !== null && (
    <MediaViewerModal
      items={ordered}
      startIndex={activeMediaIndex}
      capsuleId={capsuleId}
      currentUserId={currentUserId}
      people={people}
      moderation={moderation}
      onClose={() => setActiveMediaIndex(null)}
      onCaptionSave={(itemId, caption) => {
        setPhotos(prev => prev.map(p => p.id === itemId ? { ...p, caption } : p));
      }}
    />
  );

  // One instance: over the capsule, or inside AwardsSheet for an award.
  const storyModal = story && canShareStory && storyDetails && storyWords ? (
    <ShareStoryModal
      visible={storyVisible}
      onClose={closeStory}
      details={storyDetails}
      words={storyWords}
      photos={storyPhotos}
      award={story.award}
      myId={currentUserId}
      nameOf={storyNameOf}
    />
  ) : null;

  return (
    <View style={styles.container}>
      {heroLayer}

      <CapsuleGrid
        count={gridCount}
        tiles={tiles}
        locked={!canSeePhotos}
        flip={flip}
        width={width}
        header={header}
        headerHeight={headerHeight}
        bottomPadding={insets.bottom + 24}
        onPressTile={onPressTile}
        onLongPressTile={openGallery}
        onScroll={onScroll}
        refreshControl={(
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accentColor} progressViewOffset={insets.top} />
        )}
      />

      {/* Solid before the title and countdown scroll up to it. */}
      <Animated.View
        testID="top-bar"
        style={[styles.topBar, { opacity: scrollY.interpolate({
          inputRange: [8, 52], outputRange: [0, 1], extrapolate: 'clamp',
        }) }]}
        pointerEvents="none"
      >
        <View style={[styles.topBarFill, { height: buttonsTop + 52 }]} />
        <LinearGradient colors={[TOP_BAR, 'rgba(10,10,10,0)']} style={styles.topBarEdge} />
      </Animated.View>

      {backButton}
      {showMore && (
        <PressableScale
          style={[styles.topButton, { top: buttonsTop, right: 16 }]}
          scaleTo={0.9}
          onPress={() => setShowMenu(true)}
          accessibilityRole="button"
          accessibilityLabel="More options"
        >
          <More size={20} color="#FFFFFF" strokeWidth={2} />
        </PressableScale>
      )}

      <MediaGalleryModal
        visible={showGallery}
        items={ordered}
        onClose={() => setShowGallery(false)}
        onSelect={(index) => setActiveMediaIndex(index)}
      >
        {showGallery && viewer}
      </MediaGalleryModal>

      {!showGallery && !showAwards && viewer}

      <AwardsSheet
        visible={showAwards}
        onClose={() => setShowAwards(false)}
        awards={awards}
        capsuleId={capsuleId}
        closesAt={(capsule as any).superlative_voting_closes_at ?? null}
        members={people.filter(p => p.joined).map(p => ({ id: p.id, name: p.name, avatarUrl: p.avatarUrl }))}
        photos={photos.map(p => ({
          id: p.id,
          uploaderId: p.uploader_id,
          url: p.signedUrl,
          thumbUrl: (p.mediaType === 'video' ? p.thumbnailUri : p.thumbSignedUrl ?? p.signedUrl) ?? '',
          cacheKey: `${p.storage_key}:${p.mediaType === 'video' || p.thumbSignedUrl ? 'thumb' : 'full'}`,
          isVideo: p.mediaType === 'video',
        }))}
        onOpenPhoto={mediaId => {
          const index = ordered.findIndex(p => p.id === mediaId);
          if (index >= 0) setActiveMediaIndex(index);
        }}
        onShareAward={canShareStory ? openStory : undefined}
        overlay={showAwards ? <>{viewer}{story?.award ? storyModal : null}</> : null}
      />

      <CapsuleMenuSheet
        visible={showMenu}
        onClose={() => setShowMenu(false)}
        title={capsule.title}
        subtitle={opened
          ? chip
          : capsule.unlock_mode === 'proximity' ? 'Opens when everyone is together' : `Opens ${dayAndTime(capsule.unlock_at, Date.now())}`}
        isOwner={isOwner}
        locked={!opened}
        awardsCount={lockedAwards}
        liveActivity={liveActivityShown ? liveActivityOn : null}
        onToggleLiveActivity={handleToggleLiveActivity}
        onEdit={() => navigation.navigate('EditCapsule', { capsuleId: capsule.id })}
        onChangeCover={changeCover}
        hasCover={!!coverKey}
        onRemoveCover={handleRemoveCover}
        onDefaultAwards={() => setShowDefaults(true)}
        onManagePeople={() => navigation.navigate('ManageMembers', { capsuleId })}
        archived={!!myMember?.archived_at}
        onArchive={isJoined ? handleArchive : undefined}
        onDelete={() => setShowDeleteConfirm(true)}
      />

      <PeopleSheet
        visible={showPeople}
        onClose={() => setShowPeople(false)}
        people={people}
        limit={Number.isFinite(memberCap) ? memberCap : null}
        isOwner={isOwner}
        onManage={() => navigation.navigate('ManageMembers', { capsuleId })}
        onAdd={() => openInvite(false)}
        onOpenPerson={id => navigation.navigate('PublicProfile', { userId: id })}
      />

      <InviteSheet
        visible={showInvite}
        onClose={() => setShowInvite(false)}
        capsuleId={capsuleId}
        title={capsule.title}
        isOwner={isOwner}
        existingMemberIds={members.map(m => m.user_id)}
        ownerTier={ownerTier}
        plan={plan}
        fromSchedule={capsule.from_schedule}
        group={capsule.group}
        onInvited={load}
        initialQR={inviteQR}
        opened={opened}
      />

      <ShareMenu
        visible={showShare}
        onClose={() => setShowShare(false)}
        anchor={shareAnchor}
        onShareStory={canShareStory ? () => openStory(null) : undefined}
        onShareLink={shareLink}
        onExport={isOwner && opened && Platform.OS !== 'web' && isExportSupported() && photos.length > 0 ? handleExport : undefined}
      />

      {story && !story.award && storyModal}

      {/* Kept while it plays even if the photos go, so it can close itself. */}
      {reliveState && ((photosLoaded && reliveItems.length > 0) || play?.startPage != null) && (
        <RelivePlayer
          visible={!!play?.visible && play.startPage !== null}
          items={reliveItems}
          startPage={play?.startPage ?? TITLE}
          title={capsule.title}
          waitLine={storyWords ? [storyWords.lead, storyWords.big, storyWords.tail].filter(Boolean).join(' ') : ''}
          cover={cover}
          colors={paletteFor(capsuleId).hero}
          people={people.filter(p => p.joined).map(p => ({ id: p.id, name: p.name, avatarUrl: p.avatarUrl }))}
          currentUserId={currentUserId}
          endAction={normalAction.disabled ? null : normalAction}
          canShareStory={canShareStory}
          onPage={savePage}
          // The page stays put while it leaves.
          onClose={() => setPlay(prev => prev && { ...prev, visible: false })}
          onEndAction={runNormalAction}
          onShareStory={() => openStory(null)}
        />
      )}

      <Sheet visible={showAdd} onClose={closeAdd} onClosed={flushAdd} title="Add photos">
        <View>
          <SheetRow Icon={Camera} label="Open camera" chevron onPress={() => closeAddThen(openInAppCamera)} />
          <SheetDivider />
          <SheetRow Icon={ImageIcon} label="Camera roll" chevron onPress={() => closeAddThen(pickFromLibrary)} />
        </View>
      </Sheet>

      <Sheet
        visible={showDefaults}
        onClose={() => { setShowDefaults(false); refreshAwardsCount(); }}
        title="Default awards"
      >
        <DefaultAwardsCard mode="manage" capsuleId={capsule.id} occasion={capsule.occasion} />
      </Sheet>

      <ConfirmModal
        visible={showDeleteConfirm}
        title="Delete this capsule?"
        message="This deletes the capsule and all its memories for everyone. This can't be undone."
        confirmLabel="Delete"
        destructive
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      <ExportProgressModal
        visible={exporting}
        done={exportProgress.done}
        total={exportProgress.total}
        onCancel={() => { cancelExportRef.current = true; }}
      />
    </View>
  );
}

/** A dismissible card between the button row and the grid heading. */
function Nudge({ Icon, title, sub, button, accent, onPress, onDismiss, dismissLabel }: {
  Icon: typeof Sparkle;
  title: string;
  sub: string;
  button: string;
  accent: string;
  onPress: () => void;
  onDismiss: () => void;
  dismissLabel: string;
}) {
  return (
    <View style={[styles.extra, styles.nudge]}>
      <View style={styles.nudgeIcon}><Icon size={19} color={accent} /></View>
      <View style={styles.nudgeText}>
        <Text style={styles.nudgeTitle} maxFontSizeMultiplier={1.3}>{title}</Text>
        <Text style={styles.nudgeSub} maxFontSizeMultiplier={1.3}>{sub}</Text>
      </View>
      <PressableScale style={styles.nudgeButton} onPress={onPress} accessibilityRole="button" hitSlop={{ top: 7, bottom: 7, left: 4 }}>
        <Text style={styles.nudgeButtonText} maxFontSizeMultiplier={1.3}>{button}</Text>
      </PressableScale>
      <PressableScale onPress={onDismiss} accessibilityLabel={dismissLabel} accessibilityRole="button" hitSlop={{ top: 14, bottom: 14, left: 12, right: 16 }}>
        <Close size={16} color="#888888" />
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  heroLayer: { position: 'absolute', top: 0, left: 0, right: 0 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0 },
  topBarFill: { backgroundColor: TOP_BAR },
  topBarEdge: { height: 12 },
  topButton: {
    position: 'absolute', width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(10,10,10,0.6)', alignItems: 'center', justifyContent: 'center',
  },
  titleArea: { position: 'absolute', top: 0, left: 0, right: 0 },
  band: { position: 'absolute', left: 0, right: 0 },
  extra: { marginTop: 16, marginHorizontal: 16 },
  heading: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    marginTop: HEADING_GAP, height: HEADING_HEIGHT, marginBottom: GRID_GAP, paddingHorizontal: 16,
  },
  headingTitle: { flexShrink: 1, fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  headingRight: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  headingAction: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  headingDetail: { fontSize: 13, fontWeight: '500', color: '#888888' },
  earlyLook: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#1A1A1A', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
  earlyLookText: { flex: 1, fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  description: { fontSize: 14, color: '#888888', lineHeight: 20, textAlign: 'center' },
  muted: { color: '#888888', fontSize: 13 },
  progress: { gap: 8 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  nudge: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, backgroundColor: '#1A1A1A', padding: 12 },
  nudgeIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center' },
  nudgeText: { flex: 1, gap: 2 },
  nudgeTitle: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  nudgeSub: { fontSize: 13, fontWeight: '500', color: '#888888', lineHeight: 17 },
  nudgeButton: { borderRadius: 18, backgroundColor: '#FFFFFF', paddingHorizontal: 16, minHeight: 36, justifyContent: 'center' },
  nudgeButtonText: { fontWeight: '700', fontSize: 14, color: '#0A0A0A' },
  errorText: { color: '#FF3B30', textAlign: 'center', fontSize: 15 },
});
