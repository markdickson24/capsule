import React, { useEffect, useRef, useState } from 'react';
import { Animated, Dimensions, Keyboard, Modal, PanResponder, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import { Ionicons } from '@expo/vector-icons';
import LoadingBrand from '../LoadingBrand';
import ReportModal from '../ReportModal';
import RemoveSheet from './RemoveSheet';
import { chunk, readAllPages } from '../../../supabase/functions/_shared/paging';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { randomUUID } from '../../lib/uuid';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { haptics } from '../../lib/haptics';
import { blockStore } from '../../lib/blocks';
import { mountedSlides, shouldMountVideoPlayer } from '../../lib/viewerWindow';
import { viewerClaimsTouch } from '../../lib/viewerGestures';
import { clampPan, distanceBetween, scaleFromPinch, shouldSnapBack } from '../../lib/zoomMath';

/** The capsule screen's full-screen photo and video viewer. */

export const MEDIA_CACHE_TTL = 3 * 60 * 1000;

const SCREEN_WIDTH = Dimensions.get('window').width;
const SCREEN_HEIGHT = Dimensions.get('window').height;

export type MediaItem = {
  id: string;
  storage_key: string;
  uploader_id: string;
  uploaded_at: string;
  mediaType: 'photo' | 'video';
  signedUrl: string;
  /** Resized signed URL for grid/preview thumbnails — full-res signedUrl is for the viewer only. */
  thumbSignedUrl?: string;
  thumbnailUri?: string;
  /** Dual (PiP) photos: signed URL of the swapped composite, for tap-to-swap in the viewer. */
  altSignedUrl?: string;
  /** Storage path of the swap composite — stable cacheKey for the alt image. */
  altStorageKey?: string;
  thumbnailKey?: string;
  caption?: string | null;
};

const REACTION_EMOJIS = ['❤️', '😂', '😮', '🔥', '😢', '👏', '🤯'];


type Reaction = { id: string; media_id: string; user_id: string; emoji: string };

function ReactionsBar({
  mediaId,
  reactions,
  currentUserId,
  onAdd,
  onRemove,
}: {
  mediaId: string;
  reactions: Reaction[];
  currentUserId: string;
  onAdd: (mediaId: string, emoji: string) => void;
  onRemove: (reactionId: string) => void;
}) {
  const { accentColor } = useTheme();
  const [showPicker, setShowPicker] = useState(false);

  const groups = REACTION_EMOJIS
    .map(emoji => {
      const matching = reactions.filter(r => r.media_id === mediaId && r.emoji === emoji);
      const mine = matching.find(r => r.user_id === currentUserId);
      return { emoji, count: matching.length, myReactionId: mine?.id ?? null };
    })
    .filter(g => g.count > 0);

  const reactedEmojis = new Set(
    reactions.filter(r => r.media_id === mediaId && r.user_id === currentUserId).map(r => r.emoji)
  );

  return (
    <View style={{ position: 'absolute', bottom: 48, left: 0, right: 0, paddingHorizontal: 16 }}>
      {showPicker && (
        <View style={rs.picker}>
          {REACTION_EMOJIS.filter(e => !reactedEmojis.has(e)).map(emoji => (
            <TouchableOpacity
              key={emoji}
              onPress={() => { haptics.light(); onAdd(mediaId, emoji); setShowPicker(false); }}
              style={rs.pickerEmoji}
            >
              <Text style={{ fontSize: 28 }}>{emoji}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <View style={rs.bar}>
        {groups.map(g => (
          <TouchableOpacity
            key={g.emoji}
            style={[rs.pill, g.myReactionId && [rs.pillMine, { borderColor: accentColor, backgroundColor: `${accentColor}40` }]]}
            onPress={() => g.myReactionId ? onRemove(g.myReactionId) : onAdd(mediaId, g.emoji)}
          >
            <Text style={{ fontSize: 16 }}>{g.emoji}</Text>
            <Text style={rs.pillCount}>{g.count}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          style={rs.pill}
          onPress={() => setShowPicker(p => !p)}
          accessibilityRole="button"
          accessibilityLabel={showPicker ? 'Close reactions' : 'Add reaction'}
        >
          <Ionicons name={showPicker ? 'close' : 'add'} size={16} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const rs = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: 'transparent' },
  pillMine: { backgroundColor: 'rgba(255,107,53,0.25)', borderColor: '#FF6B35' },
  pillCount: { color: '#fff', fontSize: 13, fontWeight: '700' },
  picker: { flexDirection: 'row', justifyContent: 'center', gap: 8, backgroundColor: 'rgba(20,20,20,0.92)', borderRadius: 24, padding: 12, marginBottom: 10 },
  pickerEmoji: { padding: 4 },
});

function VideoSlide({ item, isActive }: { item: MediaItem; isActive: boolean }) {
  const player = useVideoPlayer(item.signedUrl, p => { p.loop = true; });
  useEffect(() => {
    if (isActive) player.play();
    else player.pause();
  }, [isActive]);
  return (
    <View style={{ width: SCREEN_WIDTH, height: SCREEN_HEIGHT, justifyContent: 'center', backgroundColor: '#000' }}>
      <VideoView player={player} style={{ width: SCREEN_WIDTH, height: SCREEN_HEIGHT }} contentFit="contain" />
    </View>
  );
}

/** What an early look group's owner can take down from here. */
export type Moderation = {
  /** Before it opens: reactions and saving are not switched on yet. */
  early: boolean;
  groupName: string;
  uploader: (userId: string) => { id: string; name: string; avatarUrl: string | null } | undefined;
  removePhoto: (item: MediaItem) => Promise<boolean>;
  photoRemoved: (mediaId: string) => void;
  /** Missing once opened. */
  removePerson?: (userId: string) => Promise<boolean>;
  personRemoved: (userId: string) => void;
};

export default function MediaViewerModal({
  items,
  startIndex,
  capsuleId,
  currentUserId,
  moderation,
  onClose,
  onCaptionSave,
}: {
  items: MediaItem[];
  startIndex: number;
  capsuleId: string;
  currentUserId: string;
  moderation?: Moderation;
  onClose: () => void;
  onCaptionSave: (itemId: string, caption: string | null) => void;
}) {
  // Mirrors `items` on every render so the PanResponder's handlers (and
  // goToIndex, which those handlers call) — created once via useRef and
  // therefore closed over whichever `items` array existed at mount — always
  // read the current array instead of a stale one. `items` is the parent's
  // `photos` list, which gets wholesale-replaced by fetchPhotos() from
  // several triggers that can fire while this modal is open (see the
  // `currentItemId` comment below). Without this, a stale read inside the
  // responder could report the wrong mediaType for the item actually on
  // screen — e.g. read "photo" while a video is showing after `items`
  // shrank — letting a pinch silently accumulate zoom state that then blocks
  // paging, exactly the leak the `currentItemId` resync exists to prevent
  // elsewhere.
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const currentIndexRef = useRef(startIndex);
  const [currentIndex, setCurrentIndex] = useState(startIndex);
  // Track the *id* of the item being viewed, not just its index — `items` is the
  // parent's `photos` array, which gets wholesale-replaced by fetchPhotos() from
  // several triggers that can fire while this modal is open (a background upload
  // completing is the common one). If we only tracked the index, a reorder/insert
  // would silently swap in a different photo under the user's finger, and
  // reactions/captions would target the wrong media id.
  const [currentItemId, setCurrentItemId] = useState<string | null>(items[startIndex]?.id ?? null);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [downloadDone, setDownloadDone] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [editingCaption, setEditingCaption] = useState(false);
  const [captionDraft, setCaptionDraft] = useState('');
  // Keyboard offset, animated in sync with the keyboard — KeyboardAvoidingView
  // is unreliable inside a <Modal> (and broken on the New Architecture), so the
  // caption editor lifts its box by this value instead. Driving an Animated.Value
  // over the keyboard event's own `duration` makes it glide with the keyboard
  // rather than snapping. See the overlay.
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
  // Dual (PiP) photos: per-item toggle for which lens is the main frame.
  const [swapped, setSwapped] = useState<Record<string, boolean>>({});
  const shownUrl = (item: MediaItem) =>
    swapped[item.id] && item.altSignedUrl ? item.altSignedUrl : item.signedUrl;

  useEffect(() => {
    loadReactions();
    // items.length (not the whole `items` array) — re-run when media is
    // appended to the capsule while the viewer is open (e.g. a background
    // upload landing), without re-fetching on every parent re-render that
    // hands down a new-but-same-length `items` reference.
  }, [items.length, moderation?.early]);

  async function loadReactions() {
    if (moderation?.early) return;
    // In pieces: a dorm week's ids don't fit one URL, nor its reactions one response.
    const results = await Promise.all(chunk(items.map(i => i.id), 200).map(ids =>
      readAllPages((from, to) => supabase
        .from('reactions')
        .select('id, media_id, user_id, emoji')
        .in('media_id', ids)
        .order('id')
        .range(from, to))));
    if (results.some(r => r.error)) return;
    // Hide reactions from users this person has blocked.
    setReactions(results.flatMap(r => r.rows as Reaction[]).filter(r => !blockStore.has(r.user_id)));
  }

  /** The item being removed, held so nothing retargets under the sheet. */
  const [removing, setRemoving] = useState<MediaItem | null>(null);
  const [showRemove, setShowRemove] = useState(false);

  // Move to a neighbour that is staying before the items go, so the viewer
  // stays open on it. With none left it closes itself.
  function stayOpen(gone: (item: MediaItem) => boolean) {
    const at = currentIndexRef.current;
    const next = items.slice(at + 1).find(i => !gone(i)) ?? items.slice(0, at).reverse().find(i => !gone(i));
    if (next) setCurrentItemId(next.id);
  }

  async function addReaction(mediaId: string, emoji: string) {
    const session = sessionStore.get();
    if (!session) return;
    const userId = session.user.id;
    if (reactions.some(r => r.media_id === mediaId && r.emoji === emoji && r.user_id === userId)) return;

    // Unique constraint is (media_id, user_id) — swap if user already reacted with a different emoji
    const existing = reactions.find(r => r.media_id === mediaId && r.user_id === userId);
    if (existing) {
      setReactions(prev => prev.map(r => r.id === existing.id ? { ...r, emoji } : r));
      await supabase.from('reactions').update({ emoji }).eq('id', existing.id);
      return;
    }

    const newId = randomUUID();
    const optimistic = { id: newId, media_id: mediaId, user_id: userId, emoji };
    setReactions(prev => [...prev, optimistic]);
    const { error } = await supabase
      .from('reactions')
      .insert({ id: newId, media_id: mediaId, emoji, user_id: userId });
    if (error) setReactions(prev => prev.filter(r => r.id !== newId));
  }

  async function removeReaction(reactionId: string) {
    setReactions(prev => prev.filter(r => r.id !== reactionId));
    await supabase.from('reactions').delete().eq('id', reactionId);
  }

  async function downloadCurrent() {
    const item = items[currentIndex];
    // Save whichever view is currently shown (swapped or not) for dual photos.
    const url = shownUrl(item);
    if (!url || downloading) return;
    setDownloading(true);
    setDownloadDone(false);

    try {
      if (Platform.OS === 'web') {
        const a = document.createElement('a');
        a.href = url;
        a.download = `capsule-${item.id}.${item.mediaType === 'video' ? 'mp4' : 'jpg'}`;
        a.click();
      } else {
        // writeOnly: true — we only ever add to the library, never read it.
        const { status } = await MediaLibrary.requestPermissionsAsync(true);
        if (status !== 'granted') {
          toast.error('Enable Photos access in Settings to save this.');
          setDownloading(false);
          return;
        }
        const ext = item.mediaType === 'video' ? 'mp4' : 'jpg';
        const localUri = FileSystem.cacheDirectory + `capsule-${item.id}.${ext}`;
        await FileSystem.downloadAsync(url, localUri);
        await MediaLibrary.saveToLibraryAsync(localUri);
      }
      setDownloadDone(true);
      setTimeout(() => setDownloadDone(false), 2000);
    } catch {
      toast.error("Couldn't save — try again.");
    } finally {
      setDownloading(false);
    }
  }

  const translateX = useRef(new Animated.Value(-startIndex * SCREEN_WIDTH)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const bgOpacity = useRef(new Animated.Value(1)).current;

  // Pinch-to-zoom state (photos only).
  //
  // ⚠️ Every animation on these three MUST pass useNativeDriver: true. Once the
  // first native-driven animation latches one of these to the native driver, a
  // later animation on it that omits useNativeDriver: true silently stops
  // responding — this breaks within a single viewer session, since mixing
  // drivers on an already-latched value is what fails, not surviving across
  // multiple opens. (This modal is conditionally mounted and remounts fresh
  // per open, so these three are recreated by useRef each time — a different
  // shape from the members bottom sheet's bug, where the persistent
  // membersSheetTranslateY value carries a bad driver across opens instead.)
  const zoomScale = useRef(new Animated.Value(1)).current;
  const panX = useRef(new Animated.Value(0)).current;
  const panY = useRef(new Animated.Value(0)).current;

  // JS-side mirrors of the above. Animated.Value has no synchronous getter, and
  // the gesture handlers need the current values to do their math each move.
  const scaleRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });

  // Snapshots taken at the start of a gesture.
  const pinchStartDistance = useRef(0);
  const pinchStartScale = useRef(1);
  const panStart = useRef({ x: 0, y: 0 });

  // Intrinsic (natural, pre-scale) pixel size of each loaded photo, keyed by
  // media id — populated from expo-image's onLoad event (source.width/height).
  // A plain ref, not state: it's read only from inside the PanResponder's
  // math each move, and must not trigger a re-render on every image load.
  const intrinsicSizeRef = useRef<Record<string, { w: number; h: number }>>({});

  // The pan bound must match the image's actual on-screen (contain-fit)
  // size, not the raw screen dimensions — the image renders with
  // contentFit="contain", so a photo whose aspect ratio doesn't match the
  // screen is letterboxed on one axis. Clamping against SCREEN_WIDTH/HEIGHT
  // there is far too generous and lets the user drag the photo fully off
  // screen (see CLAUDE.md). Falls back to the screen dimensions — the
  // previous, less-precise behavior — when the intrinsic size isn't known
  // yet (image still loading); panning is never blocked on this.
  const renderedSizeFor = (itemId: string | undefined): { dispW: number; dispH: number } => {
    const intrinsic = itemId ? intrinsicSizeRef.current[itemId] : undefined;
    if (!intrinsic || !(intrinsic.w > 0) || !(intrinsic.h > 0)) {
      return { dispW: SCREEN_WIDTH, dispH: SCREEN_HEIGHT };
    }
    const fit = Math.min(SCREEN_WIDTH / intrinsic.w, SCREEN_HEIGHT / intrinsic.h);
    return { dispW: intrinsic.w * fit, dispH: intrinsic.h * fit };
  };

  // Track which axis this gesture is locked to so we don't move diagonally
  const axis = useRef<'none' | 'h' | 'v' | 'zoom'>('none');

  // Return to fit-to-window immediately, with no animation. Used when changing
  // photo, where an animated unzoom would visibly play during the page slide.
  const resetZoom = () => {
    scaleRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    pinchStartDistance.current = 0;
    zoomScale.setValue(1);
    panX.setValue(0);
    panY.setValue(0);
  };

  async function saveCaption() {
    const item = items[currentIndex];
    if (!item) return;
    const trimmed = captionDraft.trim() || null;
    const previousCaption = item.caption ?? null;

    // Optimistic: patch the viewer's state + the raw `media:${capsuleId}`
    // cache immediately, roll both back if the write fails. Patching the
    // cache in place (not invalidating) is deliberate — a non-forced
    // fetchPhotos() within the next 3min (MEDIA_CACHE_TTL) would otherwise
    // rebuild `photos` from a stale cached row list and silently revert the
    // caption the user just saw save. No invalidate() here either: that
    // would also blow away the signed-URL cache derivation cost for no
    // reason (this update doesn't touch storage keys).
    onCaptionSave(item.id, trimmed);
    setEditingCaption(false);
    const mediaCacheKey = `media:${capsuleId}`;
    const cachedMedia = cache.get<any[]>(mediaCacheKey, MEDIA_CACHE_TTL);
    if (cachedMedia) {
      cache.set(
        mediaCacheKey,
        cachedMedia.map(m => (m.id === item.id ? { ...m, caption: trimmed } : m))
      );
    }

    const { error } = await supabase.from('media').update({ caption: trimmed }).eq('id', item.id);
    if (error) {
      onCaptionSave(item.id, previousCaption);
      const freshCachedMedia = cache.get<any[]>(mediaCacheKey, MEDIA_CACHE_TTL);
      if (freshCachedMedia) {
        cache.set(
          mediaCacheKey,
          freshCachedMedia.map(m => (m.id === item.id ? { ...m, caption: previousCaption } : m))
        );
      }
      toast.error("Couldn't save caption — try again.");
    }
  }

  const goToIndex = (index: number) => {
    resetZoom();
    setEditingCaption(false);
    currentIndexRef.current = index;
    setCurrentIndex(index);
    setCurrentItemId(itemsRef.current[index]?.id ?? null);
    Animated.spring(translateX, { toValue: -index * SCREEN_WIDTH, useNativeDriver: true, bounciness: 0 }).start();
  };

  // Resync to the viewed item's id whenever `items` is replaced out from under us
  // (see the `currentItemId` comment above). If the id shifted to a new index,
  // snap `currentIndex`/`currentIndexRef` and `translateX` straight there — no
  // animation, since this isn't a user-initiated swipe. If the id is gone
  // entirely (the item was deleted), close the viewer rather than show a
  // fallback photo the user never asked to see.
  useEffect(() => {
    if (currentItemId == null) return;
    const newIndex = items.findIndex(i => i.id === currentItemId);
    if (newIndex === -1) {
      onClose();
      return;
    }
    if (newIndex !== currentIndexRef.current) {
      currentIndexRef.current = newIndex;
      setCurrentIndex(newIndex);
      // `axis` tracks whether the PanResponder is mid-swipe and, if so, on which
      // axis — it's the closest thing this component has to a "gesture in
      // progress" flag. Only snap translateX when no horizontal gesture is
      // active, so we don't yank the photo out from under an actively-dragging
      // finger (onPanResponderMove writes translateX every move while
      // axis.current === 'h'). If a horizontal gesture *is* in progress, we
      // still update currentIndex/currentIndexRef above so the eventual
      // onPanResponderRelease resolves against the correct item — and even if
      // this did fight the gesture, a brief jump mid-swipe is still strictly
      // better than silently landing on/reacting to the wrong photo.
      if (axis.current !== 'h') {
        translateX.setValue(-newIndex * SCREEN_WIDTH);
      }
    }
  }, [items]);

  // Snaps the zoom/pan animated values back to defaults when the released
  // scale is below SNAP_BACK_BELOW (an accidental drift, not a deliberate
  // zoom). Shared by onPanResponderRelease's zoom branch and
  // onPanResponderTerminate, which must perform the identical cleanup when a
  // third finger landing on a header/footer button steals the gesture
  // mid-pinch (onPanResponderTerminationRequest defaults to true).
  const snapBackIfNeeded = () => {
    if (!shouldSnapBack(scaleRef.current)) return;
    scaleRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    Animated.parallel([
      Animated.spring(zoomScale, { toValue: 1, useNativeDriver: true, bounciness: 0 }),
      Animated.spring(panX, { toValue: 0, useNativeDriver: true, bounciness: 0 }),
      Animated.spring(panY, { toValue: 0, useNativeDriver: true, bounciness: 0 }),
    ]).start();
  };

  // Resets gesture-tracking state at the end of any release/termination
  // path. Extracted because it appears identically in three places: the
  // release handler's zoom branch, the release handler's final line (shared
  // by the 'v' and paging branches), and onPanResponderTerminate below.
  const endGesture = () => {
    axis.current = 'none';
    pinchStartDistance.current = 0;
  };

  const panResponder = useRef(
    PanResponder.create({
      // On a video, a touch starting in the timebar band is left to expo-video's
      // native controls, or dragging the timebar pages to the next item (see
      // src/lib/viewerGestures.ts). itemsRef, not `items`: see above.
      onStartShouldSetPanResponder: evt =>
        viewerClaimsTouch(
          itemsRef.current[currentIndexRef.current]?.mediaType === 'video',
          evt.nativeEvent.pageY,
          SCREEN_HEIGHT,
        ),
      onPanResponderGrant: () => {
        axis.current = 'none';
        pinchStartDistance.current = 0;
        // Snapshot where the image already sits, so a pan continues from here
        // rather than jumping back to centre.
        panStart.current = { ...panRef.current };
      },
      onPanResponderMove: (evt, { dx, dy }) => {
        const touches = evt.nativeEvent.touches;
        // Photo-only gate lives HERE, not in the render. If a pinch on a video
        // were allowed to run and only the drawing were suppressed, the scale
        // state would still accumulate and leak into the next photo. Reads
        // itemsRef (not a closed-over `items`) so this stays correct even
        // after `items` has been wholesale-replaced since this PanResponder
        // was created — see the itemsRef comment above.
        const currentItem = itemsRef.current[currentIndexRef.current];
        const isPhoto = currentItem?.mediaType === 'photo';

        // --- two fingers: pinch ---
        // A second finger converts a drag already locked to 'h' or 'v' into
        // a pinch. Two fingers never land at the same instant, and the first
        // one alone easily moves the 8px that locks an axis — spreading
        // fingers apart moves the lower one DOWN, which locked 'v' — so
        // refusing the conversion made pinch-to-zoom feel hard to trigger.
        // The in-progress drag is snapped back first: the zoom release
        // branch never re-syncs translateX (only goToIndex does), so it must
        // sit at exactly -index × SCREEN_WIDTH before zooming, with the
        // swipe-to-close offset and fade undone.
        if (touches.length === 2 && isPhoto) {
          if (axis.current === 'h' || axis.current === 'v') {
            translateX.setValue(-currentIndexRef.current * SCREEN_WIDTH);
            translateY.setValue(0);
            bgOpacity.setValue(1);
          }
          axis.current = 'zoom';
          const distance = distanceBetween(touches[0], touches[1]);
          if (pinchStartDistance.current === 0) {
            // First frame of this pinch — record the baseline and wait.
            pinchStartDistance.current = distance;
            pinchStartScale.current = scaleRef.current;
            return;
          }
          const nextScale = scaleFromPinch(pinchStartScale.current, pinchStartDistance.current, distance);
          scaleRef.current = nextScale;
          zoomScale.setValue(nextScale);
          // Re-clamp the existing pan against the new scale: zooming back out
          // shrinks the allowed range, and without this the image would be left
          // stranded off-centre with no way to recover it. Clamped against the
          // image's actual rendered (contain-fit) size, not the raw screen
          // dimensions — see renderedSizeFor above.
          const { dispW, dispH } = renderedSizeFor(currentItem?.id);
          const cx = clampPan(panRef.current.x, nextScale, dispW);
          const cy = clampPan(panRef.current.y, nextScale, dispH);
          panRef.current = { x: cx, y: cy };
          panX.setValue(cx);
          panY.setValue(cy);
          return;
        }

        // A pinch stays a pinch for the rest of the gesture, even if one finger
        // lifts — otherwise releasing a finger mid-zoom would page or dismiss.
        if (axis.current === 'zoom') return;

        // --- one finger while zoomed: pan the image ---
        if (scaleRef.current > 1 && isPhoto) {
          const { dispW, dispH } = renderedSizeFor(currentItem?.id);
          const cx = clampPan(panStart.current.x + dx, scaleRef.current, dispW);
          const cy = clampPan(panStart.current.y + dy, scaleRef.current, dispH);
          panRef.current = { x: cx, y: cy };
          panX.setValue(cx);
          panY.setValue(cy);
          return;
        }

        // --- unzoomed: existing axis-locked paging / swipe-to-close ---
        if (axis.current === 'none') {
          if (dy > 8 && dy > Math.abs(dx)) axis.current = 'v';
          else if (Math.abs(dx) > 8) axis.current = 'h';
        }
        if (axis.current === 'v' && dy > 0) {
          translateY.setValue(dy);
          bgOpacity.setValue(Math.max(0, 1 - dy / (SCREEN_HEIGHT * 0.45)));
        } else if (axis.current === 'h') {
          translateX.setValue(-currentIndexRef.current * SCREEN_WIDTH + dx);
        }
      },
      onPanResponderRelease: (_, { dx, dy, vx, vy }) => {
        // Anything zoom-related ends here — never page or dismiss out of a zoom.
        if (axis.current === 'zoom' || scaleRef.current > 1) {
          snapBackIfNeeded();
          endGesture();
          return;
        }

        if (axis.current === 'v') {
          if (dy > 120 || vy > 1.5) {
            Animated.timing(translateY, { toValue: SCREEN_HEIGHT, duration: 220, useNativeDriver: true }).start(onClose);
          } else {
            Animated.parallel([
              Animated.spring(translateY, { toValue: 0, useNativeDriver: true, bounciness: 6 }),
              Animated.spring(bgOpacity, { toValue: 1, useNativeDriver: true }),
            ]).start();
          }
        } else {
          const idx = currentIndexRef.current;
          let next = idx;
          if ((dx < -SCREEN_WIDTH * 0.25 || vx < -0.5) && idx < itemsRef.current.length - 1) next = idx + 1;
          else if ((dx > SCREEN_WIDTH * 0.25 || vx > 0.5) && idx > 0) next = idx - 1;
          goToIndex(next);
        }
        endGesture();
      },
      // A third finger landing on a header/footer button (close, flag,
      // download) mid-gesture requests termination by default — without
      // this handler, onPanResponderRelease never runs, so a mid-pinch
      // zoom/pan never snaps back or clears its gesture-tracking state,
      // leaving scaleRef stranded above 1 and paging blocked from then on.
      // Mirrors onPanResponderRelease's zoom branch exactly: snap back only
      // when the terminated gesture was actually zoom-related, but always
      // clear the gesture-tracking state.
      onPanResponderTerminate: () => {
        if (axis.current === 'zoom' || scaleRef.current > 1) {
          snapBackIfNeeded();
        }
        endGesture();
      },
    })
  ).current;

  // `transparent` on the Modal below is load-bearing, not cosmetic: without it
  // RN gives the Modal an opaque WHITE root container. The swipe-down dismiss
  // fades the black layer (bgOpacity 1→0 as the drag progresses, then slides it
  // fully off screen while still partly transparent), so that white root shows
  // through as a bright flash behind the photo. Transparent puts the dark
  // capsule screen (#0A0A0A) back there instead, which is what the drag should
  // be revealing.
  return (
    <Modal testID="media-viewer" visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View style={{ flex: 1, backgroundColor: '#000', opacity: bgOpacity }}>
        <Animated.View
          testID="viewer-surface"
          style={{ flex: 1, transform: [{ translateY }] }}
          {...panResponder.panHandlers}
        >
          {/* Slide row — items side by side, moved with translateX. Only those
              near the current one are mounted, each placed by its index so
              nothing shifts as the window moves. The viewed item's own index is
              included because `items` can change a render before currentIndex
              catches up (see the resync effect). */}
          <Animated.View style={{ width: SCREEN_WIDTH * items.length, flex: 1, transform: [{ translateX }] }}>
            {mountedSlides(items.length, currentIndex, items.findIndex(i => i.id === currentItemId)).map(index => {
              const item = items[index];
              return (
              <View
                key={item.id}
                testID={`viewer-slide-${item.id}`}
                style={{ position: 'absolute', top: 0, left: index * SCREEN_WIDTH, width: SCREEN_WIDTH, height: SCREEN_HEIGHT }}
              >
                {item.mediaType === 'video' ? (
                  shouldMountVideoPlayer(index, currentIndex) ? (
                    <VideoSlide item={item} isActive={index === currentIndex} />
                  ) : (
                    // Off-window: no player (see viewerWindow.ts). The frame
                    // thumbnail keeps a mid-swipe glimpse from showing black.
                    <View style={{ width: SCREEN_WIDTH, height: SCREEN_HEIGHT, backgroundColor: '#000' }}>
                      {item.thumbnailUri ? (
                        <Image
                          source={{ uri: item.thumbnailUri }}
                          style={{ width: SCREEN_WIDTH, height: SCREEN_HEIGHT }}
                          contentFit="contain"
                        />
                      ) : null}
                    </View>
                  )
                ) : (
                  // overflow: 'hidden' is load-bearing. The zoom transform below
                  // scales EVERY photo cell, and a cell scaled to s grows by
                  // (s − 1) × SCREEN_WIDTH / 2 on each side — unclipped, the next
                  // cell (drawn later, so on top) slid over the zoomed photo,
                  // covering half the screen at 2x and all of it at 3x.
                  <View style={{ width: SCREEN_WIDTH, height: SCREEN_HEIGHT, justifyContent: 'center', backgroundColor: '#000', overflow: 'hidden' }}>
                    <Animated.View
                      style={{
                        width: SCREEN_WIDTH,
                        height: SCREEN_HEIGHT,
                        // Applied to every mounted photo cell, not just the current one,
                        // which avoids swapping a native-driven transform on and
                        // off a mounted view. Only safe because each cell clips
                        // to its own bounds (overflow above) — the neighbours
                        // are zoomed too, just off screen. Paging is suppressed
                        // while zoomed, and goToIndex resets zoom.
                        //
                        // Order matters: translate BEFORE scale, so the pan is
                        // applied in untransformed space and tracks the finger
                        // 1:1 — the assumption clampPan's bound encodes.
                        transform: [{ translateX: panX }, { translateY: panY }, { scale: zoomScale }],
                      }}
                    >
                      <Image
                        source={{
                          uri: shownUrl(item),
                          // Stable cacheKey (the storage path, not the signed URL) so
                          // expo-image's disk cache survives re-signing — signed URLs
                          // get a fresh token roughly every 50 minutes, which would
                          // otherwise look like a brand-new image and force a re-download.
                          // `:full` suffix keeps this full-resolution load from colliding
                          // with the thumbnail-resolution grid/gallery cache slot for the
                          // same storage_key (see those sites' `:thumb` suffix) — without
                          // it, whichever loads first "wins" the shared cache key and the
                          // other can end up permanently showing the wrong resolution.
                          // NOTE: the branch condition must mirror shownUrl() exactly (gate on
                          // altSignedUrl) — if the alt key failed to sign, shownUrl falls back
                          // to the MAIN bytes, so the cacheKey must fall back with it.
                          cacheKey: swapped[item.id] && item.altSignedUrl && item.altStorageKey
                            ? `${item.altStorageKey}:full`
                            : `${item.storage_key}:full`,
                        }}
                        // While the full-res download is in flight, paint the grid's
                        // thumbnail instead of a black frame, crossfading to the full
                        // bytes when they land. Same URL and `:thumb` cacheKey as the
                        // grid cell that was just tapped, and the viewer can only be
                        // opened by tapping a cell that already rendered (the gallery
                        // grid or the 3-up preview), so for the item being viewed this
                        // resolves out of expo-image's memory/disk cache.
                        //
                        // It is NOT free in general, which is why it is windowed to the
                        // current index ±1 rather than set on every cell. A remote
                        // placeholder is fetched over the network like any other source
                        // (ImageView.swift's `placeholderSources` didSet ->
                        // loadPlaceholderIfNecessary -> imageManager.loadImage), and
                        // fetchPhotos' `Image.prefetch` warm-up does NOT cover it —
                        // prefetch takes no cacheKey, so it fills the URL-keyed slot,
                        // never the `:thumb` slot this reads. Set on every cell (all N were mounted then), opening
                        // a capsule fired one thumbnail request per photo, queued ahead
                        // of the full-res bytes for the photo actually on screen in
                        // SDWebImage's 6-slot downloader (making the tapped photo
                        // slower), and every uncached one spends a Supabase render-API
                        // request against the hard 100-origin-images/month quota — see
                        // CLAUDE.md "Image Transforms".
                        //
                        // Moving the window while paging causes no churn: expo-image
                        // only loads/shows a placeholder while the view is still empty
                        // (`canDisplayPlaceholder`), so setting one on a cell whose
                        // full-res already landed is a no-op, and clearing one on a cell
                        // still mid-load leaves the thumb already on screen alone.
                        //
                        // Main view only: a swapped dual photo has no alt thumbnail, and
                        // the main thumb would flash the wrong lens under it. Note the
                        // thumb is the upload-time JPEG (makeGridThumbnail), which keeps
                        // the photo's aspect ratio, so the contain-fit full-res lands
                        // on the same framing.
                        placeholder={
                          !swapped[item.id] && item.thumbSignedUrl && Math.abs(index - currentIndex) <= 1
                            ? { uri: item.thumbSignedUrl, cacheKey: `${item.storage_key}:thumb` }
                            : undefined
                        }
                        placeholderContentFit="contain"
                        style={{ width: SCREEN_WIDTH, height: SCREEN_HEIGHT }}
                        contentFit="contain"
                        transition={150}
                        // Records the photo's natural pixel size so the pinch/pan
                        // clamp can bound against its actual contain-fit rendered
                        // size instead of the raw (letterboxed) screen dimensions —
                        // see renderedSizeFor and intrinsicSizeRef above. A ref
                        // write only; must not cause a re-render.
                        onLoad={e => {
                          const { width, height } = e.source;
                          if (width > 0 && height > 0) {
                            intrinsicSizeRef.current[item.id] = { w: width, h: height };
                          }
                        }}
                      />
                    </Animated.View>
                    {/* swap button stays here, OUTSIDE the Animated.View — unscaled */}
                    {item.altSignedUrl && (
                      <TouchableOpacity
                        style={styles.swapBubble}
                        activeOpacity={0.8}
                        onPress={() => setSwapped(s => ({ ...s, [item.id]: !s[item.id] }))}
                        accessibilityRole="button"
                        accessibilityLabel="Swap front and back photo"
                      >
                        <Ionicons name="sync-outline" size={16} color="#FFFFFF" />
                      </TouchableOpacity>
                    )}
                  </View>
                )}
                {/* Caption rides inside the slide cell so it moves with translateX — swiping
                    carries each photo's caption in/out together with the photo. */}
                {item.caption ? (
                  <View style={styles.captionBanner} pointerEvents="none">
                    <Text style={styles.captionBannerText}>{item.caption}</Text>
                  </View>
                ) : null}
              </View>
              );
            })}
          </Animated.View>

          {/* Reactions */}
          {!moderation?.early && (
            <ReactionsBar
              mediaId={items[currentIndex]?.id ?? ''}
              reactions={reactions}
              currentUserId={currentUserId}
              onAdd={addReaction}
              onRemove={removeReaction}
            />
          )}

          {/* Header gradient + controls */}
          <LinearGradient
            colors={['rgba(0,0,0,0.6)', 'rgba(0,0,0,0)']}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 120 }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, marginTop: 56 }}>
              {/* Left and right clusters both flex: 1 so the counter stays screen-centred
                  when the uploader-only edit button adds width on the right. */}
              <View style={{ flex: 1, flexBasis: 0, flexDirection: 'row' }}>
                <TouchableOpacity onPress={onClose} style={{ padding: 8 }} accessibilityRole="button" accessibilityLabel="Close">
                  <Ionicons name="close" size={24} color="#fff" />
                </TouchableOpacity>
              </View>
              <View style={{ alignItems: 'center', gap: 2 }}>
                <Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>
                  {currentIndex + 1} / {items.length}
                </Text>
                {items[currentIndex]?.uploaded_at ? (
                  <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12 }}>
                    {new Date(items[currentIndex].uploaded_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </Text>
                ) : null}
              </View>
              <View style={{ flex: 1, flexBasis: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}>
                {/* Caption edit — uploader only */}
                {items[currentIndex]?.uploader_id === currentUserId && (
                  <TouchableOpacity
                    onPress={() => {
                      setCaptionDraft(items[currentIndex]?.caption ?? '');
                      setEditingCaption(true);
                    }}
                    style={{ padding: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Edit caption"
                  >
                    <Ionicons name="pencil-outline" size={22} color="#fff" />
                  </TouchableOpacity>
                )}
                {/* Three buttons is what fits beside the date, so an owner who can remove
                    their own photo isn't also offered to report it. */}
                {!(moderation && items[currentIndex]?.uploader_id === currentUserId) && (
                  <TouchableOpacity onPress={() => setShowReport(true)} style={{ padding: 8 }} accessibilityRole="button" accessibilityLabel="Report">
                    <Ionicons name="flag-outline" size={22} color="#fff" />
                  </TouchableOpacity>
                )}
                {!moderation?.early && (
                  <TouchableOpacity
                    onPress={downloadCurrent}
                    disabled={downloading}
                    style={{ padding: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={downloadDone ? 'Saved to Photos' : 'Save to Photos'}
                  >
                    {downloading ? (
                      <LoadingBrand size="small" color="#fff" />
                    ) : (
                      <Ionicons name={downloadDone ? 'checkmark-circle' : 'download-outline'} size={24} color={downloadDone ? '#30D158' : '#fff'} />
                    )}
                  </TouchableOpacity>
                )}
                {moderation && (
                  <TouchableOpacity
                    onPress={() => { setRemoving(items[currentIndex] ?? null); setShowRemove(true); }}
                    style={{ padding: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel="Remove"
                  >
                    <Ionicons name="trash-outline" size={22} color="#fff" />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </LinearGradient>

          {/* Caption edit overlay. Fills the modal with the box anchored to the
              bottom (justifyContent: flex-end); the box glides up by the animated
              kbOffset so it rides with the keyboard. We drive this from the
              Keyboard API rather than KeyboardAvoidingView because a KAV is
              unreliable inside a <Modal> (and broken on the New Architecture). */}
          {editingCaption && (
            <View style={styles.captionEditOverlay}>
              <TouchableOpacity
                style={StyleSheet.absoluteFill}
                activeOpacity={1}
                onPress={() => setEditingCaption(false)}
                accessibilityRole="button"
                accessibilityLabel="Dismiss caption editor"
              />
              <Animated.View style={[styles.captionEditBox, { transform: [{ translateY: kbOffset }] }]}>
                <Text style={styles.captionEditLabel}>Caption</Text>
                <TextInput
                  style={styles.captionEditInput}
                  value={captionDraft}
                  onChangeText={setCaptionDraft}
                  maxLength={150}
                  placeholder="Add a caption…"
                  placeholderTextColor={PLACEHOLDER_COLOR}
                  autoFocus
                  multiline={false}
                  returnKeyType="done"
                  onSubmitEditing={saveCaption}
                />
                <Text style={styles.captionEditCount}>{captionDraft.length}/150</Text>
                <View style={styles.captionEditBtns}>
                  <TouchableOpacity style={styles.captionEditCancel} onPress={() => setEditingCaption(false)}>
                    <Text style={styles.captionEditCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.captionEditSave} onPress={saveCaption}>
                    <Text style={styles.captionEditSaveText}>Save</Text>
                  </TouchableOpacity>
                </View>
              </Animated.View>
            </View>
          )}

          {moderation && (
            <RemoveSheet
              visible={showRemove}
              onClose={() => setShowRemove(false)}
              item={removing}
              currentUserId={currentUserId}
              moderation={moderation}
              onPhotoRemoved={item => { stayOpen(i => i.id === item.id); moderation.photoRemoved(item.id); }}
              onPersonRemoved={userId => { stayOpen(i => i.uploader_id === userId); moderation.personRemoved(userId); }}
            />
          )}

          <ReportModal
            visible={showReport}
            targetType="media"
            targetId={items[currentIndex]?.id ?? ''}
            capsuleId={capsuleId}
            onClose={() => setShowReport(false)}
          />
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  swapBubble: {
    position: 'absolute',
    top: 100,
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  captionBanner: {
    position: 'absolute', bottom: 140, left: 0, right: 0,
    paddingHorizontal: 24, paddingVertical: 10,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  captionBannerText: { color: '#FFFFFF', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  captionEditOverlay: {
    position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 20,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  captionEditBox: {
    backgroundColor: '#1A1A1A', padding: 20, borderTopLeftRadius: 16, borderTopRightRadius: 16,
    borderTopWidth: 1, borderColor: '#2A2A2A', gap: 10,
  },
  captionEditLabel: { color: '#888888', fontSize: 13, fontWeight: '600' },
  captionEditInput: {
    backgroundColor: '#0A0A0A', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12,
    color: '#FFFFFF', fontSize: 15, borderWidth: 1, borderColor: '#2A2A2A',
  },
  captionEditCount: { color: '#888888', fontSize: 12, textAlign: 'right' },
  captionEditBtns: { flexDirection: 'row', gap: 10 },
  captionEditCancel: {
    flex: 1, backgroundColor: '#2A2A2A', borderRadius: 12, paddingVertical: 12, alignItems: 'center',
  },
  captionEditCancelText: { color: '#888888', fontSize: 15, fontWeight: '600' },
  captionEditSave: {
    flex: 1, backgroundColor: '#FFFFFF', borderRadius: 12, paddingVertical: 12, alignItems: 'center',
  },
  captionEditSaveText: { color: '#0A0A0A', fontSize: 15, fontWeight: '700' },
});
