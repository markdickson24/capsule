import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity,
  FlatList, TextInput, Keyboard,
  Animated, PanResponder, Modal, Pressable, Dimensions, Platform,
  ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { AppStackParamList, PendingMedia } from '../../types/navigation';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { uploadQueue } from '../../lib/uploadQueue';
import { limitsForTier, videoCapTier } from '../../lib/tierLimits';
import { useEntitlements } from '../../hooks/useEntitlements';
import { proGateHit } from '../../lib/proGate';
import { limitSheet } from '../../lib/limitSheet';
import { toast } from '../../lib/toast';
import { presentPaywall } from '../../lib/purchases';
import { trimVideo } from '../../../modules/expo-video-stitcher';

type Props = NativeStackScreenProps<AppStackParamList, 'Preview'>;

type CapsuleOption = {
  capsule_id: string;
  role: string;
  capsules: {
    id: string;
    title: string;
    status: string;
    owner_id: string;
    // Photo cap keys off the capsule OWNER's tier (never the acting/guest
    // user's) — see proGateHit. Absent embed falls back to 'free' via
    // limitsForTier's own fail-safe.
    owner: { subscription_tier: string } | null;
  } | null;
};

const SCREEN_WIDTH = Dimensions.get('window').width;

export default function PreviewScreen({ route, navigation }: Props) {
  const { accentColor, onAccentColor } = useTheme();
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

  const [capsules, setCapsules] = useState<CapsuleOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Per-item captions keyed by index
  const [captions, setCaptions] = useState<Record<number, string>>({});
  const [showDiscard, setShowDiscard] = useState(false);
  // Busy while the pre-enqueue gate checks (photo/video cap RPCs, and a
  // trim-then-post round trip) are in flight — the sheet itself dismisses
  // immediately on any action tap (see limitSheet host), so "Trimming…"
  // has to be represented on this screen, not inside the sheet.
  const [busy, setBusy] = useState(false);

  // Lift the bottom panel above the keyboard, animated in sync with it. We do
  // this manually rather than with KeyboardAvoidingView because KAV is broken on
  // iOS under the New Architecture (newArchEnabled) — it simply doesn't move
  // the panel. Driving an Animated.Value over the keyboard event's own
  // `duration` makes the panel glide up/down together with the keyboard instead
  // of snapping.
  const kbOffset = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s = Keyboard.addListener(showEvt, e => {
      Animated.timing(kbOffset, {
        toValue: -(e.endCoordinates?.height ?? 0),
        duration: e.duration || 250,
        useNativeDriver: true,
      }).start();
    });
    const h = Keyboard.addListener(hideEvt, e => {
      Animated.timing(kbOffset, {
        toValue: 0,
        duration: e.duration || 250,
        useNativeDriver: true,
      }).start();
    });
    return () => { s.remove(); h.remove(); };
  }, []);

  const translateY = useRef(new Animated.Value(0)).current;
  const SWIPE_THRESHOLD = 100;

  const swipeResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, g) => g.dy > 10 && g.dy > Math.abs(g.dx),
    onPanResponderMove: (_, g) => {
      if (g.dy > 0) translateY.setValue(g.dy);
    },
    onPanResponderRelease: (_, g) => {
      if (g.dy > SWIPE_THRESHOLD) {
        setShowDiscard(true);
      }
      Animated.spring(translateY, { toValue: 0, useNativeDriver: true, tension: 80, friction: 10 }).start();
    },
  })).current;

  // Set when arriving from CapsuleDetailScreen's "+ Add Media" — preselects
  // (doesn't lock) that capsule so confirming lands back there without
  // re-picking it from the chip list.
  const targetCapsuleId: string | undefined = (route.params as any)?.targetCapsuleId;

  useEffect(() => {
    async function fetchCapsules() {
      const session = sessionStore.get();
      if (!session) return;
      const { data } = await supabase
        .from('capsule_members')
        .select('capsule_id, role, capsules(id, title, status, owner_id, owner:users!capsules_owner_id_fkey(subscription_tier))')
        .eq('user_id', session.user.id)
        .not('joined_at', 'is', null)
        .in('role', ['owner', 'contributor']);

      if (data) {
        const active = (data as CapsuleOption[]).filter(
          row => row.capsules && row.capsules.status !== 'unlocked'
        );
        setCapsules(active);
        if (targetCapsuleId) {
          setSelectedIds(new Set([targetCapsuleId]));
        } else if (active.length === 1) {
          setSelectedIds(new Set([active[0].capsule_id]));
        }
      }
    }
    fetchCapsules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    // selected, not the whole chip list. On a per-capsule RPC error, default
    // that capsule's count to 0 (fail-open, same convention as the rest of
    // this check) rather than blocking on a transient error.
    const selected = Array.from(selectedIds);
    let counts: { id: string; count: number }[];
    try {
      counts = await Promise.all(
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
    const countMap = new Map(counts.map(c => [c.id, c.count]));

    const ids = selected.filter(id => {
      const opt = capsules.find(c => c.capsule_id === id);
      const cap = opt?.capsules;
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
      .map(id => capsules.find(c => c.capsule_id === id)?.capsules)
      .filter((c): c is NonNullable<typeof c> => !!c);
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

    // Some clip(s) exceed the cap — don't enqueue anything yet. The limit
    // sheet host fires an action's onPress then unconditionally dismisses,
    // so the sheet itself can't stay open across the async trim; the
    // "Trimming…" state instead lives on this screen via `busy`.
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
    limitSheet.show({
      title: 'Video too long',
      message: overCapCount > 1
        ? `${overCapCount} of these clips are longer than the ${effectiveVideoCap}s limit for this capsule.`
        : `This clip is longer than the ${effectiveVideoCap}s limit for this capsule.`,
      icon: 'videocam',
      actions: [
        { label: 'Trim to first ' + effectiveVideoCap + 's & post', style: 'primary', onPress: trimThenPost },
        ...(ownerOfStrictest
          ? [{ label: 'Upgrade to post full', style: 'secondary' as const, onPress: () => { presentPaywall(); } }]
          : []),
        { label: 'Skip these ' + overCapCount + ' clip(s)', style: 'secondary', onPress: postSkippingOverCap },
        { label: 'Cancel', style: 'secondary', onPress: () => {} },
      ],
    });
  }

  function goCreateCapsule() {
    // Merge typed captions the same way `upload()` does for the normal
    // "Add to Capsule" path — captions are keyed by item index — so a caption
    // typed before hitting "Create Capsule" isn't silently dropped.
    const media = items.map((item, idx) => ({ ...item, caption: captions[idx] }));
    navigation.replace('Tabs', {
      screen: 'Create',
      params: { pendingMedia: media },
    });
  }

  const hasSelection = selectedIds.size > 0;
  const itemCount = items.length;
  const itemLabel = itemCount > 1
    ? `${itemCount} items`
    : currentItem?.mediaType === 'video' ? 'video' : 'photo';

  return (
    <View style={styles.container}>
      <View style={styles.mediaArea}>
        <Animated.View
          style={[StyleSheet.absoluteFill, { transform: [{ translateY }] }]}
          {...swipeResponder.panHandlers}
        >
          {itemCount === 0 ? (
            <View style={[StyleSheet.absoluteFill, styles.emptyMedia]}>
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
                const idx = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
                if (idx !== currentIndex) setCurrentIndex(idx);
              }}
              getItemLayout={(_, i) => ({ length: SCREEN_WIDTH, offset: SCREEN_WIDTH * i, index: i })}
              renderItem={({ item, index }) => (
                <View style={styles.slide}>
                  {item.mediaType === 'photo' ? (
                    <Image source={item.uri} style={StyleSheet.absoluteFill} contentFit="contain" />
                  ) : index === currentIndex ? (
                    <VideoView
                      player={player}
                      style={StyleSheet.absoluteFill}
                      contentFit="contain"
                      nativeControls={false}
                    />
                  ) : (
                    <View style={[StyleSheet.absoluteFill, styles.videoPlaceholder]}>
                      <Ionicons name="play-circle" size={56} color="rgba(255,255,255,0.4)" />
                    </View>
                  )}
                </View>
              )}
            />
          )}

          <SafeAreaView edges={['top']} style={styles.topBar}>
            <TouchableOpacity style={styles.discardBtn} onPress={() => setShowDiscard(true)} accessibilityRole="button" accessibilityLabel="Discard">
              <Ionicons name="close" size={20} color="#FFFFFF" />
            </TouchableOpacity>
            {itemCount > 1 ? (
              <View style={styles.counterPill}>
                <Text style={styles.counterText}>{currentIndex + 1} / {itemCount}</Text>
              </View>
            ) : (
              <Text style={styles.swipeHint}>Swipe down to discard</Text>
            )}
          </SafeAreaView>

          {itemCount > 1 && (
            <View style={styles.dotsRow} pointerEvents="none">
              {items.map((_, i) => (
                <View
                  key={i}
                  style={[
                    styles.dot,
                    i === currentIndex && [styles.dotActive, { backgroundColor: '#FFFFFF' }],
                  ]}
                />
              ))}
            </View>
          )}
        </Animated.View>
      </View>

      {/* Panel glides above the keyboard via the animated kbOffset (see the
          Keyboard listener above) — KeyboardAvoidingView is unreliable on iOS
          under the New Architecture, so we drive the offset ourselves, animated
          over the keyboard's own duration so it moves in sync. */}
      <Animated.View style={{ transform: [{ translateY: kbOffset }] }}>
        <SafeAreaView edges={['bottom']} style={styles.bottomPanel}>
          <View style={styles.panelInner}>
          <TextInput
            style={styles.captionInput}
            placeholder={itemCount > 1 ? `Caption for item ${currentIndex + 1}…` : 'Add a caption…'}
            placeholderTextColor={PLACEHOLDER_COLOR}
            value={captions[currentIndex] ?? ''}
            onChangeText={text => setCaptions(prev => ({ ...prev, [currentIndex]: text }))}
            maxLength={150}
            returnKeyType="done"
            blurOnSubmit
            multiline={false}
          />

          {/* Chips + Add on ONE row (was two stacked rows) — the whole point of
              the slim panel is giving the media area enough height that a
              portrait photo can span the full screen width. */}
          {capsules.length === 0 ? (
            <View style={styles.actionRow}>
              <View style={styles.emptyState}>
                <Ionicons name="cube-outline" size={20} color="#666" />
                <Text style={styles.emptyText}>No active capsules</Text>
              </View>
              <TouchableOpacity
                style={[styles.addBtn, { backgroundColor: accentColor }]}
                onPress={goCreateCapsule}
              >
                <Ionicons name="add" size={18} color={onAccentColor} />
                <Text style={[styles.addBtnText, { color: onAccentColor }]}>Create</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.actionRow}>
              <FlatList
                data={capsules}
                keyExtractor={item => item.capsule_id}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipScroll}
                contentContainerStyle={styles.chipList}
                renderItem={({ item }) => {
                  const selected = selectedIds.has(item.capsule_id);
                  return (
                    <TouchableOpacity
                      style={[styles.chip, selected && [styles.chipSelected, { backgroundColor: accentColor, borderColor: accentColor }]]}
                      onPress={() => toggleCapsule(item.capsule_id)}
                    >
                      {selected && <Ionicons name="checkmark" size={14} color={onAccentColor} />}
                      <Text style={[styles.chipText, selected && styles.chipTextSelected, selected && { color: onAccentColor }]} numberOfLines={1}>
                        {item.capsules?.title ?? 'Untitled'}
                      </Text>
                    </TouchableOpacity>
                  );
                }}
              />
              <TouchableOpacity
                style={[styles.addBtn, { backgroundColor: accentColor }, (!hasSelection || busy) && styles.addBtnDisabled]}
                onPress={upload}
                disabled={!hasSelection || busy}
                accessibilityRole="button"
                accessibilityLabel={selectedIds.size > 1 ? `Add to ${selectedIds.size} capsules` : 'Add to capsule'}
              >
                {busy ? (
                  <ActivityIndicator color={onAccentColor} size="small" />
                ) : (
                  <Text style={[styles.addBtnText, { color: onAccentColor }]}>
                    {selectedIds.size > 1 ? `Add (${selectedIds.size})` : 'Add'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>
      </SafeAreaView>
      </Animated.View>

      <Modal
        visible={showDiscard}
        transparent
        animationType="slide"
        onRequestClose={() => setShowDiscard(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setShowDiscard(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Discard this?</Text>
            <Text style={styles.sheetSubtext}>
              {itemCount > 1
                ? `These ${itemCount} items won't be saved to any capsule.`
                : `This ${itemLabel} won't be saved to any capsule.`}
            </Text>
            <TouchableOpacity style={styles.destructBtn} onPress={() => navigation.goBack()}>
              <Text style={styles.destructBtnText}>Discard</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelBtn} onPress={() => setShowDiscard(false)}>
              <Text style={styles.cancelBtnText}>Keep</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  mediaArea: { flex: 1, backgroundColor: '#000000' },
  slide: { width: SCREEN_WIDTH, height: '100%' },
  videoPlaceholder: { backgroundColor: '#000', justifyContent: 'center', alignItems: 'center' },
  emptyMedia: { backgroundColor: '#000', justifyContent: 'center', alignItems: 'center' },
  emptyMediaText: { color: '#666', fontSize: 15 },
  topBar: { paddingHorizontal: 16, paddingTop: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  discardBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center', alignItems: 'center',
  },
  swipeHint: { color: 'rgba(255,255,255,0.45)', fontSize: 12 },
  counterPill: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  counterText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  dotsRow: {
    position: 'absolute',
    top: 0, left: 0, right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 110,
  },
  dot: {
    width: 6, height: 6, borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  dotActive: { width: 18 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#1A1A1A', borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingHorizontal: 24, paddingTop: 12, paddingBottom: 40, gap: 12,
  },
  sheetHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#444', alignSelf: 'center', marginBottom: 16 },
  sheetTitle: { fontSize: 20, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  sheetSubtext: { fontSize: 14, color: '#888888', textAlign: 'center', lineHeight: 20, marginBottom: 8 },
  destructBtn: {
    width: '100%', backgroundColor: '#FF3B3015', borderWidth: 1, borderColor: '#FF3B30',
    borderRadius: 12, paddingVertical: 14, alignItems: 'center',
  },
  destructBtnText: { color: '#FF3B30', fontWeight: '700', fontSize: 16 },
  cancelBtn: { width: '100%', backgroundColor: '#2A2A2A', borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  cancelBtnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 16 },
  bottomPanel: {
    backgroundColor: '#000000',
  },
  // Layout lives on the inner KeyboardAvoidingView (the direct parent of the
  // input/chips/button) so `gap` separates them; the outer SafeAreaView only
  // paints the background and supplies the home-indicator inset.
  panelInner: {
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4,
    gap: 8,
  },
  captionInput: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    color: '#FFFFFF',
    fontSize: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  // Chips scroller + Add button share one row; the scroller flexes, the
  // button keeps its intrinsic width.
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chipScroll: { flex: 1 },
  emptyState: {
    flex: 1,
    flexDirection: 'row', alignItems: 'center', gap: 8,
  },
  emptyText: { color: '#888888', fontSize: 14 },
  chipList: { gap: 8, alignItems: 'center', paddingVertical: 2 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8,
    borderWidth: 2, borderColor: 'transparent',
    maxWidth: 180,
  },
  chipSelected: {
    backgroundColor: '#FF6B35', borderColor: '#FF6B35',
  },
  chipText: { color: '#CCCCCC', fontWeight: '600', fontSize: 14 },
  chipTextSelected: { color: '#FFFFFF', fontWeight: '700' },
  error: { color: '#FF3B30', fontSize: 13 },
  addBtn: {
    flexDirection: 'row',
    backgroundColor: '#FF6B35', borderRadius: 12,
    paddingVertical: 11, paddingHorizontal: 18,
    alignItems: 'center', justifyContent: 'center',
    gap: 6,
  },
  addBtnDisabled: { backgroundColor: '#2A2A2A' },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  uploadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
