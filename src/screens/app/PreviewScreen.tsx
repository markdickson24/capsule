import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, Keyboard, Animated, PanResponder,
  Pressable, Platform, ActivityIndicator, useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { AppStackParamList, PendingMedia } from '../../types/navigation';
import { uploadQueue } from '../../lib/uploadQueue';
import { limitsForTier, videoCapTier } from '../../lib/tierLimits';
import { useEntitlements } from '../../hooks/useEntitlements';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { proGateHit } from '../../lib/proGate';
import { limitSheet } from '../../lib/limitSheet';
import { toast } from '../../lib/toast';
import { presentPaywall } from '../../lib/purchases';
import { reportError } from '../../lib/sentry';
import {
  buttonLabel, discardSubtitle, newCapsuleSub, noCapsuleExists, pickerOrder, pillLines,
  type Destination, type DestinationState, type LoadState,
} from '../../lib/previewDestination';
import { trimVideo } from '../../../modules/expo-video-stitcher';
import PressableScale from '../../components/PressableScale';
import { Close } from '../../components/capsule/CapsuleIcons';
import { Play } from '../../components/PeopleIcons';
import DestinationPill from '../../components/preview/DestinationPill';
import CaptionPill from '../../components/preview/CaptionPill';
import CapsulePickerSheet from '../../components/preview/CapsulePickerSheet';
import DiscardSheet from '../../components/preview/DiscardSheet';
import VideoTooLongSheet, { type TooLong } from '../../components/preview/VideoTooLongSheet';

type Props = NativeStackScreenProps<AppStackParamList, 'Preview'>;

const SWIPE_THRESHOLD = 100;
const MAX_DOTS = 8;
// From the button's bottom edge: its height, the gap under the card, and the caption's inset in the card.
const CAPTION_ABOVE_GAP = 52 + 15 + 20;

export default function PreviewScreen({ route, navigation }: Props) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Under the button. A little less than the home indicator's inset; phones without one still get a margin.
  const bottomGap = Math.max(insets.bottom - 1, 16);
  const { isPro, loading: entitlementsLoading } = useEntitlements();

  const items: PendingMedia[] = useMemo(() => {
    const params: any = route.params;
    if (Array.isArray(params?.media)) return params.media;
    if (params?.uri && params?.mediaType) {
      return [{ uri: params.uri, mediaType: params.mediaType, altUri: params.altUri, durationMs: params.durationMs }];
    }
    return [];
  }, [route.params]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const currentItem = items[currentIndex];

  const player = useVideoPlayer(
    currentItem?.mediaType === 'video' ? currentItem.uri : null,
    p => { p.loop = true; p.play(); }
  );

  const [capsules, setCapsules] = useState<Destination[]>([]);
  const [load, setLoad] = useState<LoadState>('loading');
  const { timedOut } = useLoadingTimeout(load === 'loading');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Per-item captions keyed by index
  const [captions, setCaptions] = useState<Record<number, string>>({});
  const [showDiscard, setShowDiscard] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [tooLong, setTooLong] = useState<TooLong | null>(null);
  const [showTooLong, setShowTooLong] = useState(false);
  // Busy while the pre-enqueue gate checks (photo/video cap RPCs, and a
  // trim-then-post round trip) are in flight — the sheet closes before an
  // action runs, so "Trimming…" shows on this screen's button.
  const [busy, setBusy] = useState(false);

  // Lift the caption and button above the keyboard, over the photo. Done by
  // hand because KeyboardAvoidingView is broken on iOS under the New
  // Architecture; the keyboard event's own duration keeps them in step with it.
  const buttonShift = useRef(new Animated.Value(0)).current;
  const captionShift = useRef(new Animated.Value(0)).current;
  const gapRef = useRef(bottomGap);
  gapRef.current = bottomGap;
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const move = (button: number, caption: number, duration: number) => Animated.parallel([
      Animated.timing(buttonShift, { toValue: button, duration, useNativeDriver: true }),
      Animated.timing(captionShift, { toValue: caption, duration, useNativeDriver: true }),
    ]).start();
    const s = Keyboard.addListener(showEvt, e => {
      // Button ends 12 above the keyboard, the caption 26 above the button.
      const lift = (e.endCoordinates?.height ?? 0) - gapRef.current;
      move(Math.min(0, -(lift + 12)), Math.min(0, -(lift + 3)), e.duration || 250);
    });
    const h = Keyboard.addListener(hideEvt, e => move(0, 0, e.duration || 250));
    return () => { s.remove(); h.remove(); };
  }, []);

  const translateY = useRef(new Animated.Value(0)).current;
  const captionY = useRef(Animated.add(captionShift, translateY)).current;

  const swipeResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, g) => g.dy > 10 && g.dy > Math.abs(g.dx),
    onPanResponderMove: (_, g) => {
      if (g.dy > 0) translateY.setValue(g.dy);
    },
    onPanResponderRelease: (_, g) => {
      if (g.dy > SWIPE_THRESHOLD) {
        Keyboard.dismiss();
        setShowDiscard(true);
      }
      Animated.spring(translateY, { toValue: 0, useNativeDriver: true, tension: 80, friction: 10 }).start();
    },
  })).current;

  // Set when arriving from CapsuleDetailScreen's "+ Add Media" — preselects
  // (doesn't lock) that capsule so confirming lands back there without
  // re-picking it.
  const targetCapsuleId: string | undefined = (route.params as any)?.targetCapsuleId;

  async function fetchCapsules() {
    setLoad('loading');
    try {
      const session = sessionStore.get();
      if (!session) throw new Error('No session');
      const { data, error } = await supabase
        .from('capsule_members')
        .select('capsule_id, capsules(id, title, status, owner_id, cover_key, unlock_at, unlock_mode, owner:users!capsules_owner_id_fkey(subscription_tier))')
        .eq('user_id', session.user.id)
        .not('joined_at', 'is', null)
        .in('role', ['owner', 'contributor']);
      if (error || !data) throw error ?? new Error('No capsule data');

      const active = (data as unknown as { capsules: Destination | null }[])
        .flatMap(row => (row.capsules && row.capsules.status !== 'unlocked' ? [row.capsules] : []));
      const preselected = new Set(
        targetCapsuleId ? [targetCapsuleId] : active.length === 1 ? [active[0].id] : [],
      );
      setCapsules(pickerOrder(active, preselected, Date.now()));
      setSelectedIds(preselected);
      setLoad('ready');
      loadCounts(active);
    } catch (e) {
      reportError(e, { where: 'PreviewScreen.fetchCapsules' });
      setLoad('error');
    }
  }

  // After the list is up: a count that fails is just left out.
  function loadCounts(list: Destination[]) {
    list.forEach(async ({ id }) => {
      try {
        const { data } = await supabase.rpc('capsule_media_count', { p_capsule_id: id });
        if (typeof data === 'number') setCounts(prev => ({ ...prev, [id]: data }));
      } catch (e) {
        reportError(e, { where: 'PreviewScreen.loadCounts' });
      }
    });
  }

  useEffect(() => {
    fetchCapsules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A request that never answers must not leave the button disabled for good.
  useEffect(() => {
    if (timedOut) setLoad(prev => (prev === 'loading' ? 'error' : prev));
  }, [timedOut]);

  function toggleCapsule(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Optimistic: hand everything to the background upload queue and navigate
  // immediately. The capsule grid renders the pending items as local-URI tiles
  // with per-item progress/retry, and the queue toasts when the batch drains.
  async function upload() {
    if (busy || selectedIds.size === 0 || items.length === 0) return;
    Keyboard.dismiss();

    const currentUserId = sessionStore.get()?.user.id;
    setBusy(true);

    // Pro gate: unlike CapsuleDetailScreen (always exactly one target), this
    // screen can fan out to multiple selected capsules — each is checked
    // against ITS OWN owner's tier + current count and skipped individually
    // on overflow (partial fill across capsules), rather than blocking the
    // whole batch.
    //
    // The current media count must come from the `capsule_media_count` RPC,
    // not a `media(count)` embed on the capsules query — the `media` SELECT
    // RLS policy hides all rows (owner included) while a capsule is
    // surprise-mode-locked (`owner_preview_locked`, the default for new
    // capsules), which would silently collapse the cap check to only
    // catching a single oversized batch and never accumulation across
    // multiple uploads. Only fetched for the capsules the user actually
    // selected, and read now rather than taken from the pill's counts. On a
    // per-capsule RPC error, default that capsule's count to 0 (fail-open,
    // same convention as the rest of this check) rather than blocking on a
    // transient error.
    const selected = Array.from(selectedIds);
    let fresh: { id: string; count: number }[];
    try {
      fresh = await Promise.all(
        selected.map(async id => ({
          id,
          count: (await supabase.rpc('capsule_media_count', { p_capsule_id: id })).data ?? 0,
        }))
      );
    } catch (e) {
      // A thrown rejection (real fetch failure, not the normal {data,error}
      // resolution) must still release the busy lock — otherwise the Add
      // button stays stuck disabled/spinning until the screen remounts.
      setBusy(false);
      toast.error('Something went wrong. Try again.');
      return;
    }
    const countMap = new Map(fresh.map(c => [c.id, c.count]));

    const ids = selected.filter(id => {
      const cap = capsules.find(c => c.id === id);
      if (!cap) return true; // shouldn't happen; fail open rather than silently drop
      const photoCap = limitsForTier(cap.owner?.subscription_tier).photosPerCapsule;
      const existing = countMap.get(id) ?? 0;
      if (existing + items.length > photoCap) {
        proGateHit({
          currentUserIsHost: cap.owner_id === currentUserId,
          guestMessage: `This capsule is full — free capsules hold up to ${photoCap} photos.`,
          title: 'This capsule is full',
          ownerMessage: 'Capsule Pro raises the limit to 1000 photos.',
        });
        return false;
      }
      return true;
    });
    if (ids.length === 0) {
      setBusy(false);
      return;
    }

    // Video-length gate: keyed off the STRICTEST tier among the capsules that
    // will actually receive this batch (i.e. `ids`, post-photo-gate — a
    // capsule already excluded above for being full gets no media either
    // way, so its tier shouldn't tighten/loosen the cap for the rest).
    const targets = ids
      .map(id => capsules.find(c => c.id === id))
      .filter((c): c is Destination => !!c);
    // Per-target cap via videoCapTier: the owner's DB tier, except the current
    // user's own capsules also trust their live entitlement (webhook-desync guard).
    const videoCapFor = (t: (typeof targets)[number]) => limitsForTier(
      videoCapTier(t.owner?.subscription_tier, t.owner_id === currentUserId, isPro, entitlementsLoading),
    ).videoSeconds;
    const effectiveVideoCap = targets.length > 0
      ? Math.min(...targets.map(videoCapFor))
      : limitsForTier('free').videoSeconds;
    // Whether the current user owns one of the targets driving the strictest
    // cap — only then is "Upgrade" a meaningful action (upgrading a tier the
    // user doesn't own wouldn't lift this particular cap).
    const ownerOfStrictest = targets.some(
      t => t.owner_id === currentUserId && videoCapFor(t) === effectiveVideoCap
    );

    const isOverCap = (item: PendingMedia) =>
      item.mediaType === 'video' && item.durationMs != null && item.durationMs / 1000 > effectiveVideoCap;
    const overCapCount = items.filter(isOverCap).length;

    // Shared enqueue+navigate implementation — used by the no-gate path below
    // and by both sheet actions (trim / skip), so there's exactly one place
    // that builds the upload-queue payload and decides where to land.
    function enqueueItems(pairs: { item: PendingMedia; idx: number }[]) {
      uploadQueue.enqueue(
        ids.flatMap(id =>
          pairs.map(({ item, idx }) => ({
            capsuleId: id,
            uri: item.uri,
            mediaType: item.mediaType,
            altUri: item.altUri,
            caption: captions[idx],
            mimeType: item.mimeType,
          }))
        )
      );
      if (ids.length === 1) {
        navigation.replace('CapsuleDetail', { capsuleId: ids[0] });
      } else {
        navigation.replace('Tabs', { screen: 'Home' });
      }
    }

    if (overCapCount === 0) {
      enqueueItems(items.map((item, idx) => ({ item, idx })));
      return;
    }

    // Some clip(s) exceed the cap — don't enqueue anything yet. The sheet
    // closes before its action runs, so the trim's busy state lives on this
    // screen via `busy`.
    async function trimThenPost() {
      setBusy(true);
      try {
        const trimmed = await Promise.all(
          items.map(async (item, idx) => {
            if (isOverCap(item)) {
              const outUri = await trimVideo(item.uri, effectiveVideoCap);
              return { item: { ...item, uri: outUri, durationMs: effectiveVideoCap * 1000 }, idx };
            }
            return { item, idx };
          })
        );
        enqueueItems(trimmed);
      } catch (e) {
        toast.error('Couldn’t trim the video. Try again.');
        setBusy(false);
      }
    }

    function postSkippingOverCap() {
      const kept = items
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => !isOverCap(item));
      if (kept.length === 0) return; // nothing left to post — stay on Preview
      enqueueItems(kept);
    }

    setBusy(false);
    // A full-capsule notice raised just above would be a second Modal, which
    // iOS refuses to present; this question takes its place.
    limitSheet.hide();
    setTooLong({
      overCap: overCapCount,
      seconds: effectiveVideoCap,
      onTrim: trimThenPost,
      onSkip: postSkippingOverCap,
      onUpgrade: ownerOfStrictest ? () => { presentPaywall(); } : undefined,
    });
    setShowTooLong(true);
  }

  function goCreateCapsule() {
    // Merge typed captions the same way `upload()` does for the normal
    // "Add to Capsule" path — captions are keyed by item index — so a caption
    // typed before hitting "Create Capsule" isn't silently dropped.
    const media = items.map((item, idx) => ({ ...item, caption: captions[idx] }));
    navigation.replace('CreateCapsule', { pendingMedia: media });
  }

  const itemCount = items.length;
  const kind = currentItem?.mediaType;
  const destination: DestinationState = { load, capsules, selected: selectedIds, itemCount, kind };
  const noneExist = noCapsuleExists(destination);
  const lines = pillLines(destination, counts, Date.now());
  const label = load === 'loading' ? 'Choose a capsule' : buttonLabel(destination);

  function openPicker() {
    Keyboard.dismiss();
    setShowPicker(true);
  }

  function askDiscard() {
    Keyboard.dismiss();
    if (itemCount === 0) navigation.goBack();
    else setShowDiscard(true);
  }

  function onPillPress() {
    if (load === 'error') fetchCapsules();
    else if (noneExist) goCreateCapsule();
    else openPicker();
  }

  function onMainPress() {
    if (load === 'error' || noneExist || selectedIds.size === 0) onPillPress();
    else upload();
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <Animated.View style={[styles.cardWrap, { transform: [{ translateY }] }]} {...swipeResponder.panHandlers}>
        <View style={styles.card}>
          {itemCount === 0 ? (
            <View style={styles.emptyMedia}>
              <Text style={styles.emptyMediaText}>Nothing to preview</Text>
            </View>
          ) : (
            <FlatList
              style={StyleSheet.absoluteFill}
              data={items}
              keyExtractor={(_, i) => String(i)}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              scrollEnabled={itemCount > 1}
              onMomentumScrollEnd={e => {
                const idx = Math.round(e.nativeEvent.contentOffset.x / width);
                if (idx !== currentIndex) setCurrentIndex(idx);
              }}
              getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
              renderItem={({ item, index }) => (
                <Pressable style={[styles.slide, { width }]} onPress={Keyboard.dismiss} accessible={false}>
                  {item.mediaType === 'photo' ? (
                    <Image source={item.uri} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : index === currentIndex ? (
                    <View style={StyleSheet.absoluteFill} pointerEvents="none">
                      <VideoView
                        player={player}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        nativeControls={false}
                      />
                    </View>
                  ) : (
                    <View style={styles.videoPlaceholder}>
                      <Play size={48} color="rgba(255,255,255,0.4)" />
                    </View>
                  )}
                </Pressable>
              )}
            />
          )}

          {itemCount > 0 && (
            <View style={styles.pillRow} pointerEvents="box-none">
              <DestinationPill
                title={lines.title}
                sub={lines.sub}
                loading={load === 'loading'}
                badge={noneExist ? 'none' : load === 'error' ? 'muted' : 'lock'}
                chevron={load === 'ready' && !noneExist}
                maxWidth={width - 2 * 76}
                onPress={onPillPress}
              />
            </View>
          )}

          <PressableScale style={styles.discardBtn} onPress={askDiscard} accessibilityRole="button" accessibilityLabel="Discard">
            <Close size={24} color="#FFFFFF" />
          </PressableScale>

          {itemCount > 1 && (
            <>
              {itemCount <= MAX_DOTS && (
                <View style={styles.dotsRow} pointerEvents="none">
                  <View style={styles.dots}>
                    {items.map((_, i) => (
                      <View key={i} style={[styles.dot, i === currentIndex && styles.dotActive]} />
                    ))}
                  </View>
                </View>
              )}
              <View style={styles.counterPill} pointerEvents="none">
                <Text style={styles.counterText} maxFontSizeMultiplier={1.2}>{currentIndex + 1} of {itemCount}</Text>
              </View>
            </>
          )}
        </View>
      </Animated.View>

      <Animated.View style={[styles.footer, { paddingBottom: bottomGap, transform: [{ translateY: buttonShift }] }]}>
        {itemCount > 0 && (
          <PressableScale
            style={[styles.mainBtn, load === 'loading' && styles.mainBtnWaiting]}
            onPress={onMainPress}
            disabled={busy || load === 'loading'}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: busy || load === 'loading', busy }}
          >
            {busy ? (
              <ActivityIndicator color="#0A0A0A" size="small" />
            ) : (
              <Text style={styles.mainBtnText} numberOfLines={1} maxFontSizeMultiplier={1.2}>{label}</Text>
            )}
          </PressableScale>
        )}
      </Animated.View>

      {/* Outside the card, so it can rise with the keyboard while the photo stays put. */}
      {itemCount > 0 && (
        <Animated.View
          style={[styles.captionRow, { bottom: bottomGap + CAPTION_ABOVE_GAP, transform: [{ translateY: captionY }] }]}
          pointerEvents="box-none"
        >
          <CaptionPill
            value={captions[currentIndex] ?? ''}
            onChangeText={text => setCaptions(prev => ({ ...prev, [currentIndex]: text }))}
            maxWidth={width - 32}
          />
        </Animated.View>
      )}

      <CapsulePickerSheet
        visible={showPicker}
        capsules={capsules}
        counts={counts}
        selected={selectedIds}
        newSub={newCapsuleSub(itemCount, kind)}
        onToggle={toggleCapsule}
        onNew={goCreateCapsule}
        onClose={() => setShowPicker(false)}
      />
      <DiscardSheet
        visible={showDiscard}
        subtitle={discardSubtitle(itemCount, kind)}
        onDiscard={() => navigation.goBack()}
        onClose={() => setShowDiscard(false)}
      />
      <VideoTooLongSheet visible={showTooLong} info={tooLong} onClose={() => setShowTooLong(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  cardWrap: { flex: 1 },
  card: { flex: 1, borderRadius: 28, overflow: 'hidden', backgroundColor: '#1A1A1A' },
  slide: { height: '100%' },
  videoPlaceholder: { ...StyleSheet.absoluteFillObject, backgroundColor: '#000000', justifyContent: 'center', alignItems: 'center' },
  emptyMedia: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },
  emptyMediaText: { color: '#888888', fontSize: 15 },
  discardBtn: {
    position: 'absolute', left: 16, top: 12,
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center', alignItems: 'center',
  },
  pillRow: { position: 'absolute', top: 11, left: 0, right: 0, alignItems: 'center' },
  counterPill: {
    position: 'absolute', right: 16, top: 70,
    height: 32, borderRadius: 18, paddingHorizontal: 14, justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  counterText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  // Centred on the counter's line.
  dotsRow: { position: 'absolute', top: 77, left: 0, right: 0, alignItems: 'center' },
  dots: {
    flexDirection: 'row', gap: 6, paddingHorizontal: 8, paddingVertical: 6,
    borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.45)',
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' },
  dotActive: { width: 18 },
  footer: { paddingTop: 15, paddingHorizontal: 16 },
  mainBtn: {
    height: 52, borderRadius: 26, paddingHorizontal: 20, backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  mainBtnWaiting: { opacity: 0.4 },
  mainBtnText: { color: '#0A0A0A', fontSize: 17, fontWeight: '700' },
  captionRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});
