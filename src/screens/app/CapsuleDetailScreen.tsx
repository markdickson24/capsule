import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import LoadingBrand from '../../components/LoadingBrand';
import ProgressBar from '../../components/ProgressBar';
import { uploadQueue } from '../../lib/uploadQueue';
import { toast } from '../../lib/toast';
import { useUploadTasks } from '../../hooks/useUploadTasks';
import {
  View, Text, StyleSheet, ScrollView, RefreshControl,
  TouchableOpacity, Modal, TextInput, Keyboard,
  Share, Platform, Dimensions, Animated, PanResponder, FlatList, AppState, Switch,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import ViewShot from 'react-native-view-shot';
import { Image } from 'expo-image';
import { SafeAreaView, SafeAreaProvider } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as VideoThumbnails from 'expo-video-thumbnails';
import * as MediaLibrary from 'expo-media-library';
import * as Location from 'expo-location';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { randomUUID } from '../../lib/uuid';
import { Avatar } from './ProfileScreen';
import { Ionicons } from '@expo/vector-icons';
import { Capsule } from '../../types/database';
import { AppStackParamList } from '../../types/navigation';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { useTour, useTourTarget } from '../../context/TourContext';
import ConfirmModal from '../../components/ConfirmModal';
import ReportModal from '../../components/ReportModal';
import AwardsSection from '../../components/AwardsSection';
import DefaultAwardsCard from '../../components/DefaultAwardsCard';
import InfoTooltip from '../../components/InfoTooltip';
import { blockStore } from '../../lib/blocks';
import { isDemoAccountId } from '../../lib/demoAccounts';
import { limitsForTier } from '../../lib/tierLimits';
import { assetDurationMs } from '../../lib/mediaDuration';
import { shouldMountVideoPlayer } from '../../lib/viewerWindow';
import { proGateHit } from '../../lib/proGate';
import { useBlockedUsers } from '../../hooks/useBlockedUsers';
import { listFriends, type FriendProfile } from '../../lib/friends';
import ProBadge from '../../components/ProBadge';
import ExportProgressModal from '../../components/ExportProgressModal';
import { exportCapsule, isExportSupported, ExportItem } from '../../lib/exportCapsule';
import SkeletonBox, { SkeletonCircle, SkeletonText, SkeletonMemberRow, SkeletonMediaGrid } from '../../components/Skeleton';
import RetryPrompt from '../../components/RetryPrompt';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { cache } from '../../lib/cache';
import { fetchAwardsData } from '../../lib/awardsData';
import { haptics } from '../../lib/haptics';
import Enter, { Late } from '../../components/Enter';
import { capsuleMorph } from '../../components/CapsuleMorph';
import CapsuleCover, { COVER_GAP, COVER_RADIUS, COVER_SIZE, CoverLook, TOP_BAR_HEIGHT } from '../../components/CapsuleCover';
import { paletteFor } from '../../lib/homeCapsules';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEntitlements } from '../../hooks/useEntitlements';
import { presentPaywall } from '../../lib/purchases';
import { reportError } from '../../lib/sentry';
import { clampPan, distanceBetween, scaleFromPinch, shouldSnapBack } from '../../lib/zoomMath';
import { viewerClaimsTouch } from '../../lib/viewerGestures';
import { galleryItemLayout } from '../../lib/galleryLayout';
import { mergeCapsuleUpdate } from '../../lib/mergeCapsuleUpdate';
import { isLiveActivitySupported, startLiveActivity, endLiveActivity } from '../../../modules/expo-live-activity';
import { pickerErrorMessage, isICloudPickerError } from '../../lib/mediaErrors';

type Props = NativeStackScreenProps<AppStackParamList, 'CapsuleDetail'>;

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

type UserResult = { id: string; display_name: string; avatar_url: string | null };

// Invite-row avatar. Uses the shared <Avatar>, same as the members list and
// members sheet on this screen — these rows used to hard-render a letter
// circle and never showed a real photo, and the search query didn't even
// fetch avatar_url (the friends tab had it and ignored it).
const AVATAR_PX = 36;

type MediaItem = {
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
  caption?: string | null;
};

const roleIonicon: Record<string, keyof typeof Ionicons.glyphMap> = {
  owner: 'star',
  contributor: 'pencil-outline',
  viewer: 'eye-outline',
};

const roleLabel: Record<string, string> = {
  owner: 'Owner',
  contributor: 'Contributor',
  viewer: 'Viewer',
};

function ProgressRing({ progress, size = 160, stroke = 10, color = '#FF6B35', trackColor = '#2A2A2A' }: {
  progress: number; size?: number; stroke?: number; color?: string; trackColor?: string;
}) {
  const p = Math.min(1, Math.max(0, progress));
  const half = size / 2;
  const deg = p * 360;
  const rightRot = -135 + Math.min(deg, 180);
  const leftRot = -135 + Math.max(deg - 180, 0);
  return (
    <View style={{ width: size, height: size }}>
      <View style={{ position: 'absolute', left: half, width: half, height: size, overflow: 'hidden' }}>
        <View style={{
          position: 'absolute', left: -half, width: size, height: size,
          borderRadius: half, borderWidth: stroke,
          borderTopColor: color, borderRightColor: color,
          borderBottomColor: trackColor, borderLeftColor: trackColor,
          transform: [{ rotate: `${rightRot}deg` }],
        }} />
      </View>
      <View style={{ position: 'absolute', left: 0, width: half, height: size, overflow: 'hidden' }}>
        <View style={{
          position: 'absolute', left: 0, width: size, height: size,
          borderRadius: half, borderWidth: stroke,
          borderTopColor: trackColor, borderRightColor: trackColor,
          borderBottomColor: color, borderLeftColor: color,
          transform: [{ rotate: `${leftRot}deg` }],
        }} />
      </View>
    </View>
  );
}

// The ring runs in two phases when the capsule has a `contribution_start_at`:
// pre-start it counts down to the START date ("Not started yet" / "Starts …"),
// then at the start moment it flips to the usual unlock countdown ("Capsule
// locked" / "Unlocks …"). Same visual, different labels. With no start date it's
// just the unlock countdown as before.
function CountdownRing({ unlockAt, startAt, createdAt }: { unlockAt: string; startAt?: string | null; createdAt?: string | null }) {
  const { accentColor } = useTheme();
  const [now, setNow] = useState(Date.now());

  const ONE_DAY = 1000 * 60 * 60 * 24;

  useEffect(() => {
    // Self-rescheduling tick: every second once under a day remains (so the
    // countdown is live to the second), every minute when further out. The
    // active target is the start date while pre-start, else the unlock date, so
    // the tick keeps running across the start moment and only stops at unlock.
    let id: ReturnType<typeof setTimeout>;
    const tick = () => {
      const nowMs = Date.now();
      setNow(nowMs);
      const startMs = startAt ? new Date(startAt).getTime() : 0;
      const prestart = !!startAt && startMs > nowMs;
      const target = prestart ? startMs : new Date(unlockAt).getTime();
      const r = target - nowMs;
      if (!prestart && r <= 0) return; // unlocked — stop ticking
      // r<=0 here means the start moment just passed: tick again promptly so the
      // phase flips to the unlock countdown.
      const delay = r <= 0 ? 500 : (r < ONE_DAY ? 1000 : 60_000);
      id = setTimeout(tick, delay);
    };
    tick();
    return () => clearTimeout(id);
  }, [unlockAt, startAt]);

  const startMs = startAt ? new Date(startAt).getTime() : 0;
  const prestart = !!startAt && startMs > now;
  const target = prestart ? startMs : new Date(unlockAt).getTime();
  const created = createdAt ? new Date(createdAt).getTime() : null;
  // Ring is full at the window start and empties toward the target. Pre-start
  // the window is created→start; once started it's start→unlock (so the ring
  // resets to full at the start moment and counts down to unlock).
  const windowStart = prestart
    ? (created ?? target - 365 * ONE_DAY)
    : (startAt ? startMs : (created ?? target - 365 * ONE_DAY));
  const remaining = Math.max(0, target - now);
  const progress = (target - windowStart) > 0 ? remaining / (target - windowStart) : 0;

  const days = Math.floor(remaining / ONE_DAY);
  const hours = Math.floor((remaining % ONE_DAY) / (1000 * 60 * 60));
  const minutes = Math.floor((remaining % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((remaining % (1000 * 60)) / 1000);
  let timeStr: string;
  if (remaining <= 0) timeStr = prestart ? 'Starting soon' : 'Unlocking soon';
  else if (days > 0) timeStr = `${days}d ${hours}h left`;
  else if (hours > 0) timeStr = `${hours}h ${minutes}m ${seconds}s left`;
  else if (minutes > 0) timeStr = `${minutes}m ${seconds}s left`;
  else timeStr = `${seconds}s left`;

  const targetDateStr = new Date(target).toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric',
  });

  return (
    <View style={cds.wrap}>
      <View style={{ width: 180, height: 180 }}>
        <ProgressRing progress={progress} size={180} stroke={12} color={accentColor} />
        <View style={cds.center}>
          <Ionicons name="lock-closed" size={48} color={accentColor} />
        </View>
      </View>
      <Text style={cds.title}>{prestart ? 'Not started yet' : 'Capsule locked'}</Text>
      <Text style={cds.date}>{prestart ? `Starts ${targetDateStr}` : `Unlocks ${targetDateStr}`}</Text>
      <Text style={[cds.left, { color: accentColor }]}>{timeStr}</Text>
    </View>
  );
}

const cds = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 10, paddingVertical: 24 },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  date: { fontSize: 15, color: '#888888' },
  left: { fontSize: 24, fontWeight: '800', color: '#FF6B35' },
});

function getTimeLeft(unlockAt: string) {
  const diff = new Date(unlockAt).getTime() - Date.now();
  if (diff <= 0) return null;
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  return { days, hours };
}

async function sendInviteNotification(capsuleId: string, inviteeId: string) {
  // The push is sent by the send-invite-push edge function, which reads the
  // invitee's push_token server-side (clients have no read access to it).
  // Best-effort — the in-app notification is created by the notify_on_invite
  // DB trigger regardless of whether the push succeeds.
  try {
    await supabase.functions.invoke('send-invite-push', {
      body: { capsuleId, inviteeId },
    });
  } catch {
    // ignore
  }
}

function InviteModal({
  capsuleId,
  capsuleTitle,
  existingMemberIds,
  isOwner,
  ownerTier,
  onClose,
  onInvited,
}: {
  capsuleId: string;
  capsuleTitle: string;
  existingMemberIds: string[];
  isOwner: boolean;
  ownerTier: string;
  onClose: () => void;
  onInvited: () => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const [tab, setTab] = useState<'friends' | 'search'>('friends');
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserResult[]>([]);
  const [inviting, setInviting] = useState<string | null>(null);
  const [invitedIds, setInvitedIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [showQR, setShowQR] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inviteTimestamps = useRef<number[]>([]);
  const viewShotRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, []);

  useEffect(() => {
    listFriends()
      .then(fs => setFriends(fs.filter(f => !existingMemberIds.includes(f.id) && !blockStore.has(f.id))))
      .catch(err => reportError(err, { where: 'InviteModal.listFriends' }));
  }, []);

  // Friends not yet invited this session.
  const friendsToShow = friends.filter(f => !invitedIds.includes(f.id));

  function onSearch(text: string) {
    setQuery(text);
    if (debounce.current) clearTimeout(debounce.current);
    if (text.trim().length < 2) { setResults([]); return; }
    debounce.current = setTimeout(async () => {
      const { data } = await supabase
        .from('users')
        .select('id, display_name, avatar_url')
        .ilike('display_name', `%${text.trim()}%`)
        .limit(8);
      if (data) {
        setResults(
          (data as UserResult[]).filter(
            u => !existingMemberIds.includes(u.id) && !invitedIds.includes(u.id) && !blockStore.has(u.id)
              && !isDemoAccountId(u.id)
          )
        );
      }
    }, 300);
  }

  async function invite(userId: string) {
    // Member cap keys off the capsule OWNER's tier, not the acting user's.
    // existingMemberIds already covers joined + pending (see the members
    // query in load() — it has no joined_at filter); invitedIds.length adds
    // this-session sends so a multi-invite batch can't run past the cap.
    const memberCap = limitsForTier(ownerTier).membersPerCapsule;
    const currentCount = existingMemberIds.length + invitedIds.length;
    if (currentCount >= memberCap) {
      proGateHit({
        currentUserIsHost: isOwner,
        guestMessage: 'This capsule is full — its host is on the free plan.',
        title: 'This capsule is full',
        ownerMessage: 'Capsule Pro raises the limit to 50 members.',
      });
      return;
    }
    const now = Date.now();
    inviteTimestamps.current = inviteTimestamps.current.filter(t => now - t < 60_000);
    if (inviteTimestamps.current.length >= 10) {
      setError('Too many invites — please wait a moment before sending more.');
      return;
    }
    inviteTimestamps.current.push(now);
    setInviting(userId);
    setError('');
    const { error: err } = await supabase.from('capsule_members').insert({
      capsule_id: capsuleId,
      user_id: userId,
      role: 'contributor',
    });
    if (err) {
      setError('Could not send invite. They may already be a member.');
    } else {
      setInvitedIds(prev => [...prev, userId]);
      setResults(prev => prev.filter(u => u.id !== userId));
      onInvited();
      sendInviteNotification(capsuleId, userId);
    }
    setInviting(null);
  }

  async function shareLink() {
    await Share.share({
      message: `Join my Capsule "${capsuleTitle}" — add your photos before it locks! https://getcapsuleapp.com/join/${capsuleId}`,
    });
  }

  async function handleSaveQR() {
    // Success and failure both go through the toast system now — the error
    // slot is reserved for actual errors, not "saved ✓" confirmations.
    try {
      if (Platform.OS !== 'web') {
        // writeOnly: true — we only ever add to the library, never read it.
        const { status } = await MediaLibrary.requestPermissionsAsync(true);
        if (status !== 'granted') {
          toast.error('Enable Photos access in Settings to save the QR code.');
          return;
        }
      }
      const uri = await viewShotRef.current?.capture?.();
      if (!uri) return;
      await MediaLibrary.saveToLibraryAsync(uri);
      toast.show('QR code saved to camera roll');
    } catch {
      toast.error("Couldn't save the QR code — try again.");
    }
  }

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaProvider>
      <SafeAreaView style={ms.container}>
        <View style={ms.header}>
          <Text style={ms.title}>Invite People</Text>
          <TouchableOpacity onPress={onClose}>
            <Text style={[ms.done, { color: accentColor }]}>Done</Text>
          </TouchableOpacity>
        </View>

        <View style={ms.tabs}>
          {(['friends', 'search'] as const).map(t => (
            <TouchableOpacity
              key={t}
              style={[ms.tab, tab === t && { backgroundColor: accentColor }]}
              onPress={() => setTab(t)}
              activeOpacity={0.8}
            >
              <Text style={[ms.tabText, tab === t && ms.tabTextActive, tab === t && { color: onAccentColor }]}>
                {t === 'friends' ? 'Friends' : 'Search'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {tab === 'search' ? (
          <>
            <TextInput
              style={ms.input}
              placeholder="Search by username…"
              placeholderTextColor={PLACEHOLDER_COLOR}
              value={query}
              onChangeText={onSearch}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
            />
            {results.length > 0 && (
              <View style={ms.results}>
                {results.map(u => (
                  <View key={u.id} style={ms.row}>
                    <Avatar url={u.avatar_url} name={u.display_name} size={AVATAR_PX} />
                    <Text style={ms.name}>{u.display_name}</Text>
                    <TouchableOpacity
                      style={[ms.inviteBtn, { backgroundColor: accentColor }]}
                      onPress={() => invite(u.id)}
                      disabled={!!inviting}
                    >
                      <Text style={[ms.inviteBtnText, { color: onAccentColor }]}>{inviting === u.id ? '…' : 'Invite'}</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
          </>
        ) : (
          <View style={ms.results}>
            {friendsToShow.length === 0 ? (
              <Text style={ms.emptyTab}>
                {friends.length === 0
                  ? 'No friends to add yet. Add friends from their profile.'
                  : 'All your friends are already in this capsule.'}
              </Text>
            ) : (
              friendsToShow.map(f => (
                <View key={f.id} style={ms.row}>
                  <Avatar url={f.avatar_url} name={f.display_name} size={AVATAR_PX} />
                  <Text style={ms.name}>{f.display_name}</Text>
                  <TouchableOpacity
                    style={[ms.inviteBtn, { backgroundColor: accentColor }]}
                    onPress={() => invite(f.id)}
                    disabled={!!inviting}
                  >
                    <Text style={[ms.inviteBtnText, { color: onAccentColor }]}>{inviting === f.id ? '…' : 'Invite'}</Text>
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        )}

        {error ? <Text style={ms.error}>{error}</Text> : null}

        {invitedIds.length > 0 && (
          <Text style={ms.success}>
            {invitedIds.length} invite{invitedIds.length > 1 ? 's' : ''} sent ✓
          </Text>
        )}

        <View style={ms.sep} />

        <TouchableOpacity style={ms.shareBtn} onPress={shareLink}>
          <Text style={ms.shareBtnText}>Share Invite Link</Text>
        </TouchableOpacity>

        {isOwner && (
          <TouchableOpacity style={ms.qrToggleBtn} onPress={() => setShowQR(true)}>
            <Ionicons name="qr-code-outline" size={16} color="#888888" />
            <Text style={ms.qrToggleBtnText}>Show QR Code</Text>
          </TouchableOpacity>
        )}

        {/* QR Code overlay — shown when isOwner taps "Show QR Code" */}
        {showQR && (
          <View style={ms.qrOverlay}>
            <TouchableOpacity style={ms.qrCloseBtn} onPress={() => { setShowQR(false); setError(''); }}>
              <Ionicons name="chevron-down" size={24} color="#ffffff" />
            </TouchableOpacity>
            <Text style={ms.qrHeading}>Scan to join</Text>
            <Text style={ms.qrSub}>{capsuleTitle}</Text>
            <ViewShot ref={viewShotRef} options={{ format: 'png', quality: 1 }}>
              <View style={ms.qrBox}>
                <QRCode
                  value={`https://getcapsuleapp.com/join/${capsuleId}`}
                  size={210}
                  color="#FFFFFF"
                  backgroundColor="#1A1A1A"
                />
              </View>
            </ViewShot>
            {error ? <Text style={ms.qrMsg}>{error}</Text> : null}
            <View style={ms.qrActions}>
              <TouchableOpacity style={ms.qrActionBtn} onPress={shareLink}>
                <Ionicons name="share-outline" size={18} color="#ffffff" />
                <Text style={ms.qrActionText}>Share Link</Text>
              </TouchableOpacity>
              {Platform.OS !== 'web' && (
                <TouchableOpacity style={ms.qrActionBtn} onPress={handleSaveQR}>
                  <Ionicons name="download-outline" size={18} color="#ffffff" />
                  <Text style={ms.qrActionText}>Save QR</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
      </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const SCREEN_WIDTH = Dimensions.get('window').width;
const SCREEN_HEIGHT = Dimensions.get('window').height;

// How many grid thumbnails to warm up front. The grid is 3-up, so this is
// roughly four rows — a screenful plus a little scroll headroom. Kept modest
// on purpose: prefetching the whole capsule would contend with the cells the
// user is actually looking at, which is slower, not faster.
const GRID_PREFETCH_COUNT = 12;

// Shared with fetchPhotos' own `media:${capsuleId}` cache.get/set below, so a
// same-shape patch (e.g. saveCaption) checks freshness the same way the
// screen's own read does.
const MEDIA_CACHE_TTL = 3 * 60 * 1000;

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

function MediaViewerModal({
  items,
  startIndex,
  capsuleId,
  currentUserId,
  onClose,
  onCaptionSave,
}: {
  items: MediaItem[];
  startIndex: number;
  capsuleId: string;
  currentUserId: string;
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
  }, [items.length]);

  async function loadReactions() {
    const mediaIds = items.map(i => i.id);
    const { data } = await supabase
      .from('reactions')
      .select('id, media_id, user_id, emoji')
      .in('media_id', mediaIds);
    // Hide reactions from users this person has blocked.
    if (data) setReactions((data as Reaction[]).filter(r => !blockStore.has(r.user_id)));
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
          style={{ flex: 1, transform: [{ translateY }] }}
          {...panResponder.panHandlers}
        >
          {/* Slide row — all items side by side, moved with translateX */}
          <Animated.View style={{ flexDirection: 'row', width: SCREEN_WIDTH * items.length, flex: 1, transform: [{ translateX }] }}>
            {items.map((item, index) => (
              <View key={item.id} style={{ width: SCREEN_WIDTH, height: SCREEN_HEIGHT }}>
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
                        // Applied to every photo cell, not just the current one,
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
                        // never the `:thumb` slot this reads. Set on all N cells, opening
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
            ))}
          </Animated.View>

          {/* Reactions */}
          <ReactionsBar
            mediaId={items[currentIndex]?.id ?? ''}
            reactions={reactions}
            currentUserId={currentUserId}
            onAdd={addReaction}
            onRemove={removeReaction}
          />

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
                <TouchableOpacity onPress={() => setShowReport(true)} style={{ padding: 8 }} accessibilityRole="button" accessibilityLabel="Report">
                  <Ionicons name="flag-outline" size={22} color="#fff" />
                </TouchableOpacity>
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

function MediaGalleryModal({
  visible,
  items,
  onClose,
  onSelect,
  children,
}: {
  visible: boolean;
  items: MediaItem[];
  onClose: () => void;
  onSelect: (index: number) => void;
  // The viewer, when opened from this gallery. Rendered INSIDE this Modal so
  // iOS presents it from the gallery's view controller — see the parent.
  children?: React.ReactNode;
}) {
  const thumbSize = (Dimensions.get('window').width - 4) / 3;

  return (
    <Modal testID="media-gallery" visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider>
      <SafeAreaView style={gal.container}>
        <View style={gal.header}>
          <Text style={gal.title}>All Media</Text>
          <Text style={gal.count}>{items.length}</Text>
          <TouchableOpacity onPress={onClose} style={gal.closeBtn} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={22} color="#888888" />
          </TouchableOpacity>
        </View>
        <FlatList
          data={items}
          numColumns={3}
          keyExtractor={item => item.id}
          initialNumToRender={15}
          maxToRenderPerBatch={12}
          windowSize={5}
          getItemLayout={(_, index) => galleryItemLayout(thumbSize, index)}
          renderItem={({ item, index }) => (
            <TouchableOpacity
              testID={`gallery-thumb-${index}`}
              style={[gal.thumb, { width: thumbSize, height: thumbSize }]}
              onPress={() => onSelect(index)}
              activeOpacity={0.8}
            >
              {(item.mediaType === 'photo' || item.thumbnailUri) && (
                <Image
                  source={{
                    uri: item.mediaType === 'video' ? item.thumbnailUri : (item.thumbSignedUrl ?? item.signedUrl),
                    // Stable cacheKey — same rationale as the viewer above. Suffix tracks
                    // which bytes are actually loading: `:thumb` when a thumbnail-res URL
                    // is available, `:full` when falling back to the full-res signedUrl
                    // (matches the viewer's `:full` key so that fallback case is a real
                    // cache hit instead of a fresh download). Never bare `storage_key` —
                    // that would collide with whichever resolution loads first.
                    cacheKey: item.mediaType === 'video' ? undefined : `${item.storage_key}:${item.thumbSignedUrl ? 'thumb' : 'full'}`,
                  }}
                  recyclingKey={item.id}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  transition={150}
                />
              )}
              {item.mediaType === 'video' && (
                <View style={gal.playOverlay}>
                  <Ionicons name="play" size={20} color="#fff" />
                </View>
              )}
            </TouchableOpacity>
          )}
          ItemSeparatorComponent={() => <View style={{ height: 2 }} />}
          columnWrapperStyle={{ gap: 2 }}
        />
      </SafeAreaView>
      </SafeAreaProvider>
      {children}
    </Modal>
  );
}

// Check-ins expire after 10 minutes (mirrors the check_in RPC's window), so a
// seeded "already checked in" state only counts if it's within that window.
const CHECKIN_WINDOW_MS = 10 * 60 * 1000;

function CheckInCard({ capsuleId, accentColor, dateGate, initialCheckedIn, onUnlocked }: {
  capsuleId: string;
  accentColor: string;
  dateGate: boolean;
  initialCheckedIn: boolean;
  onUnlocked: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ checkedIn: number; total: number; inRange: boolean } | null>(null);
  // Whether THIS user has an active check-in. Seeded from their own row's
  // checkin_at (so it survives navigating away and back within the window) and
  // set true the moment their own check-in RPC succeeds.
  const [iCheckedIn, setICheckedIn] = useState(initialCheckedIn);
  const [error, setError] = useState('');

  async function handleCheckIn() {
    setError('');
    setBusy(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError('Location permission is needed to check in.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const { data, error: rpcErr } = await supabase.rpc('check_in', {
        p_capsule_id: capsuleId,
        p_lat: pos.coords.latitude,
        p_lng: pos.coords.longitude,
      });
      if (rpcErr || !data) { setError('Check-in failed. Please try again.'); return; }
      const r = data as { unlocked: boolean; checked_in: number; total: number; within_range: boolean };
      setProgress({ checkedIn: r.checked_in, total: r.total, inRange: r.within_range });
      // The RPC recorded this caller's location, so they're now checked in.
      setICheckedIn(true);
      if (r.unlocked) onUnlocked();
    } catch {
      setError('Could not get your location. Make sure location services are on.');
    } finally {
      setBusy(false);
    }
  }

  const allHere = progress && progress.checkedIn === progress.total;

  return (
    <View style={chk.card}>
      <Ionicons name="location-outline" size={30} color={accentColor} />
      <View style={chk.titleRow}>
        <Text style={chk.title}>Unlocks when everyone's together</Text>
        <InfoTooltip
          title="Proximity Unlock"
          body={"Everyone needs to tap 'Check In' while within about 100 meters of each other.\n\nCheck-ins expire after 10 minutes, so make sure everyone taps around the same time.\n\nThe capsule opens automatically once all joined members have checked in and are in range."}
          size={17}
          color="#555555"
        />
      </View>
      <Text style={chk.sub}>
        {progress
          ? `${progress.checkedIn} of ${progress.total} ${progress.total === 1 ? 'member' : 'members'} here`
          : iCheckedIn
            ? "You're checked in — waiting on the group."
            : 'Tap below to share your location with the group.'}
      </Text>
      {allHere && !progress!.inRange ? (
        <Text style={chk.hint}>Everyone's checked in, but you're too far apart.</Text>
      ) : null}
      {dateGate ? <Text style={chk.hint}>Also waiting on the unlock date.</Text> : null}
      {error ? <Text style={chk.error}>{error}</Text> : null}
      {/* Once checked in, the button confirms it (and still re-checks in on tap,
          since check-ins expire after 10 min and everyone must be in range at once). */}
      <TouchableOpacity
        style={[
          chk.btn,
          iCheckedIn
            ? { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: accentColor }
            : { backgroundColor: accentColor },
        ]}
        onPress={handleCheckIn}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={iCheckedIn ? "You're checked in. Tap to check in again." : "Check in"}
      >
        {busy ? (
          <LoadingBrand size="small" color={iCheckedIn ? accentColor : '#FFFFFF'} />
        ) : iCheckedIn ? (
          <View style={chk.btnDoneRow}>
            <Ionicons name="checkmark-circle" size={18} color={accentColor} />
            <Text style={[chk.btnText, { color: accentColor }]}>You're checked in</Text>
          </View>
        ) : (
          <Text style={chk.btnText}>We're here — check in</Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const chk = StyleSheet.create({
  card: {
    backgroundColor: '#1A1A1A',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2A2A2A',
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 17, fontWeight: '700', color: '#FFFFFF', textAlign: 'center' },
  sub: { fontSize: 14, color: '#888888', textAlign: 'center' },
  hint: { fontSize: 13, color: '#888888', textAlign: 'center' },
  error: { fontSize: 13, color: '#FF3B30', textAlign: 'center' },
  btn: {
    marginTop: 8,
    alignSelf: 'stretch',
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
  },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
  btnDoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

export default function CapsuleDetailScreen({ route, navigation }: Props) {
  const { accentColor, onAccentColor } = useTheme();
  const { capsuleId, justCreated, fromCard } = route.params;
  const [capsule, setCapsule] = useState<Capsule | null>(null);
  // Last-applied status, so applyCapsule() can tell a live active→unlocked
  // transition (drive the reveal) from simply opening an already-unlocked
  // capsule. null until the first capsule is applied this mount.
  const prevStatusRef = useRef<string | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  // Post-create invite nudge (UX.md 2.2): a brand-new capsule with just its
  // owner is a failed core loop — nothing to anticipate, no reveal, no award
  // voting. Only worth surfacing on the landing that immediately follows
  // creation (route param, not persisted), and only until the user acts on
  // it or dismisses it.
  const [inviteNudgeDismissed, setInviteNudgeDismissed] = useState(false);
  // Post-unlock Pro upsell (monetization-strategy.md §"Show the paywall at the
  // moment of success"): a dismissible nudge — not an auto-popped modal, which
  // would step on the reveal — shown to a non-Pro owner once a capsule has
  // unlocked. Dismissal persists per-capsule so it doesn't re-nag on every
  // visit. Native-only (purchases don't run on web) and Pro-gated below.
  const { isPro, loading: entitlementsLoading } = useEntitlements();
  const [proNudgeDismissed, setProNudgeDismissed] = useState(true); // hidden until the async read resolves
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState({ done: 0, total: 0 });
  // Set true by the export modal's Cancel; exportCapsule polls it per file boundary.
  const cancelExportRef = useRef(false);
  // Monotonic write-generation guard for handleToggleLiveActivity: two
  // in-flight toggle writes (a rapid double-tap of the Switch) can resolve
  // out of order over the network even though JS is single-threaded — the
  // second (later-intent) request can settle before the first. Each
  // invocation snapshots this counter; only the invocation whose snapshot
  // still matches the live counter when its write resolves is allowed to
  // act on the result (restore-on-error, cache invalidate). A superseded
  // write's result is discarded rather than clobbering the newer intent.
  // Mirrors uploadQueue.ts's cacheGeneration / useLiveActivities.ts's
  // generationRef.
  const liveActivityGenRef = useRef(0);
  const [photos, setPhotos] = useState<MediaItem[]>([]);
  const [mediaCount, setMediaCount] = useState(0);
  const [activeMediaIndex, setActiveMediaIndex] = useState<number | null>(null);
  const [showGallery, setShowGallery] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(loading);
  const countdownTourRef = useTourTarget('capsule-countdown');
  const addMediaTourRef = useTourTarget('capsule-add-media');
  const inviteTourRef = useTourTarget('capsule-invite');
  const awardsTourRef = useTourTarget('capsule-awards');

  async function onRefresh() {
    setRefreshing(true);
    // force=true — pull-to-refresh must see other members' uploads too,
    // which our own cache.invalidate calls wouldn't know about.
    await Promise.all([load(), fetchPhotos(true)]);
    setRefreshing(false);
  }
  const [error, setError] = useState('');
  const [currentUserId, setCurrentUserId] = useState('');
  const [showInvite, setShowInvite] = useState(false);
  const [showMembersSheet, setShowMembersSheet] = useState(false);
  // Decoupled from showMembersSheet so the swipe-down-to-close animation can
  // finish playing before the Modal actually unmounts — mirrors
  // SuggestCategoryModal's visible/mounted split. animationType is 'none'
  // (not the Modal's built-in 'slide') because we drive the whole open/close
  // transform ourselves via membersSheetTranslateY, so a mid-drag position can
  // continue smoothly into the close animation instead of snapping first.
  const [membersSheetMounted, setMembersSheetMounted] = useState(false);
  // A persistent (component-lifetime) useRef value, unlike MediaViewerModal's
  // which remounts fresh every open — so every animation touching it MUST use
  // useNativeDriver: false. React Native's native driver permanently latches a
  // value the first time useNativeDriver:true runs on it; a later JS-driven
  // .setValue() (our drag) on a native-latched value silently stops updating.
  // Mixing drivers on a value that's only ever created once would work on the
  // first open/close cycle and then regress on the second.
  const membersSheetTranslateY = useRef(new Animated.Value(SCREEN_HEIGHT)).current;
  useEffect(() => {
    if (showMembersSheet) {
      setMembersSheetMounted(true);
      membersSheetTranslateY.setValue(SCREEN_HEIGHT);
      Animated.timing(membersSheetTranslateY, { toValue: 0, duration: 260, useNativeDriver: false }).start();
    } else if (membersSheetMounted) {
      Animated.timing(membersSheetTranslateY, { toValue: SCREEN_HEIGHT, duration: 220, useNativeDriver: false })
        .start(() => setMembersSheetMounted(false));
    }
    // membersSheetMounted intentionally omitted — including it would re-fire
    // this effect right after the close animation's own setMembersSheetMounted(false).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showMembersSheet]);

  // Load the per-capsule Pro-nudge dismissal flag. Starts hidden (true) and
  // only reveals the nudge if this capsule hasn't been dismissed before.
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(`cap_pro_nudge_dismissed:${capsuleId}`)
      .then(v => { if (active) setProNudgeDismissed(v === '1'); })
      .catch(() => { if (active) setProNudgeDismissed(false); });
    return () => { active = false; };
  }, [capsuleId]);

  function dismissProNudge() {
    setProNudgeDismissed(true);
    AsyncStorage.setItem(`cap_pro_nudge_dismissed:${capsuleId}`, '1').catch(() => {});
  }

  // Scroll position of the member list, tracked via a ref (not state) so
  // reading it inside the PanResponder callbacks never triggers a re-render.
  const membersScrollY = useRef(0);
  // Swipe-down-to-dismiss, attached to the whole sheet (see the outer
  // Animated.View below) so a downward drag anywhere on it — handle, header,
  // or over the member rows — dismisses it, matching MediaViewerModal.
  //
  // The member list is a vertical ScrollView, so dismiss and scroll share the
  // same axis and can't be split by direction alone (unlike PreviewScreen's
  // outer-vertical vs inner-horizontal swipe). Instead we only claim the
  // gesture for a downward drag once the list is already scrolled to the top —
  // mirroring native iOS overscroll-to-dismiss.
  //
  // We use the *capture* move variant, not the bubble-phase
  // onMoveShouldSetPanResponder: capture is evaluated top-down before the
  // touch reaches the ScrollView's own native scroll recognizer, which is
  // necessary to win against it once it's already scrolling — a bubble-phase
  // callback is asked too late. onStartShouldSetPanResponder stays false (no
  // capture variant is set either) so a stationary touch is never
  // intercepted — only real movement past the threshold escalates into this
  // responder, which is what lets a plain tap still reach the nested close
  // (X) button and each member row's TouchableOpacity.
  const membersSheetPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (_, g) =>
        membersScrollY.current <= 0 && g.dy > 4 && g.dy > Math.abs(g.dx),
      onPanResponderMove: (_, g) => {
        if (g.dy > 0) membersSheetTranslateY.setValue(g.dy);
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy > 120 || g.vy > 1.5) {
          setShowMembersSheet(false);
        } else {
          Animated.spring(membersSheetTranslateY, { toValue: 0, useNativeDriver: false, bounciness: 6 }).start();
        }
      },
      // Once a dismiss drag is underway, don't let the ScrollView reclaim the
      // responder mid-gesture.
      onPanResponderTerminationRequest: () => false,
      // Native can still force-terminate (e.g. a system gesture). Without
      // this the sheet would be left stranded partway down.
      onPanResponderTerminate: () => {
        Animated.spring(membersSheetTranslateY, { toValue: 0, useNativeDriver: false, bounciness: 6 }).start();
      },
    })
  ).current;
  // Optimistic uploads: the background queue owns all upload state. Pending
  // items render as local-URI tiles in the grid; this screen just reflects
  // the queue.
  const uploadTasks = useUploadTasks(capsuleId);
  const uploading = uploadTasks.some(t => t.status === 'uploading');
  const uploadProgress = uploadQueue.getProgress(capsuleId);
  const prevTaskCountRef = useRef(0);
  const [showPickerOptions, setShowPickerOptions] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // The tour measures its targets as they appear, so they must not be moving.
  const { active: tourActive } = useTour();

  // Opened from a card on Home: CapsuleMorph does the moving and this screen
  // appears under it. Any custom animation stops iOS's swipe-back from tracking
  // the finger, so once it's open it's back to 'default'.
  const [cardLook] = useState(() => (fromCard ? capsuleMorph.look(capsuleId) : null));
  useEffect(() => {
    if (!fromCard) return;
    const id = setTimeout(() => navigation.setOptions({ animation: 'default' }), 400);
    return () => clearTimeout(id);
  }, [navigation, fromCard]);
  const closingRef = useRef(false);
  function goBack() {
    if (closingRef.current) return;
    closingRef.current = !!fromCard && capsuleMorph.close(capsuleId, () => navigation.goBack());
    // The native screen needs the new animation before it's removed.
    if (closingRef.current) navigation.setOptions({ animation: 'none' });
    else navigation.goBack();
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
    // Key collection + storage cleanup + the capsule delete all happen
    // server-side in one SECURITY DEFINER RPC — a client-side select on
    // `media` can't see any rows while the capsule is locked in surprise
    // mode (owner_preview_locked), which used to leave every file orphaned
    // in the capsule-media bucket. See BUGS.md #1 /
    // 20260718090000_delete_capsule_with_storage.sql.
    // Storage first, rows second — and that order is forced, not preferred.
    // storage.protect_delete() blocks deleting storage.objects from SQL, so the
    // blob can only be removed through the Storage API, which is RLS-gated on
    // "you own the capsule". Once the capsule row is gone that check can never
    // pass again, so anything not removed here is orphaned permanently.
    //
    // The key list comes from a SECURITY DEFINER RPC because the media SELECT
    // policy hides rows from the owner while the capsule is locked in surprise
    // mode — a client-side select would return zero rows and silently orphan
    // everything, which is the original bug this whole path exists to fix.
    try {
      const { data: keys, error: keysErr } = await supabase.rpc('capsule_storage_keys', {
        p_capsule_id: capsuleId,
      });
      if (keysErr) throw new Error(keysErr.message);
      if (keys?.length) {
        const { error: rmErr } = await supabase.storage.from('capsule-media').remove(keys);
        if (rmErr) throw new Error(rmErr.message);
      }
    } catch (e) {
      // Best-effort: orphaned blobs are a storage-cost problem, a capsule that
      // won't delete is a user-facing one. Proceed and report.
      reportError(e, { where: 'CapsuleDetail.confirmDelete.storage', extra: { capsuleId } });
    }

    const { error: deleteErr } = await supabase.rpc('delete_capsule_with_storage', {
      p_capsule_id: capsuleId,
    });
    setDeleting(false);
    if (deleteErr) {
      setShowDeleteConfirm(false);
      toast.error("Couldn't delete the capsule — try again.");
      return;
    }

    setShowDeleteConfirm(false);
    cache.invalidate('capsules', 'profile');
    navigation.reset({ index: 0, routes: [{ name: 'Tabs' }] });
  }
  const revealOpacity = useRef(new Animated.Value(0)).current;
  const revealScale = useRef(new Animated.Value(0.8)).current;
  const [showReveal, setShowReveal] = useState(false);

  function triggerReveal() {
    setShowReveal(true);
    Animated.parallel([
      Animated.spring(revealScale, { toValue: 1, useNativeDriver: true }),
      Animated.timing(revealOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
    ]).start(() => {
      setTimeout(() => {
        Animated.timing(revealOpacity, { toValue: 0, duration: 600, useNativeDriver: true }).start(
          () => setShowReveal(false)
        );
      }, 2500);
    });
  }

  async function fetchPhotos(force = false) {
    // Cache the media row list itself (not just the signed URLs derived from
    // it) so a cache hit skips the DB read entirely. Short TTL since new
    // uploads should show up reasonably fast; force=true (pull-to-refresh)
    // always bypasses it, since another member's upload wouldn't trigger our
    // local cache.invalidate.
    const mediaCacheKey = `media:${capsuleId}`;
    let mediaData = force ? null : cache.get<any[]>(mediaCacheKey, MEDIA_CACHE_TTL);
    if (!mediaData) {
      const { data } = await supabase
        .from('media')
        .select('id, storage_key, alt_storage_key, thumbnail_key, uploader_id, uploaded_at, media_type, caption')
        .eq('capsule_id', capsuleId)
        .order('uploaded_at', { ascending: false });
      mediaData = data ?? [];
      cache.set(mediaCacheKey, mediaData);
    }

    if (mediaData.length > 0) {
      // Rows are readable, so the row count itself IS the true count — no
      // need for the RPC round-trip.
      setMediaCount(mediaData.length);
    } else {
      // Zero rows is ambiguous: genuinely empty, or RLS is hiding them
      // (locked surprise-mode capsule, owner included). The RPC is the only
      // way to tell them apart, so it's only worth calling in this case.
      supabase
        .rpc('capsule_media_count', { p_capsule_id: capsuleId })
        .then(({ data }) => { if (typeof data === 'number') setMediaCount(data); });
    }

    if (!mediaData || mediaData.length === 0) { setPhotos([]); return; }

    // Hide media uploaded by users this person has blocked.
    const visibleMedia = mediaData.filter((m: any) => !blockStore.has(m.uploader_id));
    if (visibleMedia.length === 0) { setPhotos([]); return; }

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
      const { data: signedData } = await supabase.storage
        .from('capsule-media')
        .createSignedUrls(allKeysToSign, 3600);
      signedUrlMap = {};
      allKeysToSign.forEach((k, i) => {
        const u = signedData?.[i]?.signedUrl;
        if (u) signedUrlMap![k] = u;
      });
      cache.set(urlCacheKey, signedUrlMap);
    }

    const items: MediaItem[] = visibleMedia.map((m: any) => {
      const signedUrl = signedUrlMap![m.storage_key] ?? '';
      // Upload-time thumbnail (see uploadQueue.runTask): a small JPEG made from
      // the local file, shown as-is. Deliberately NOT routed through Supabase's
      // render API — that bills per distinct origin image (100/month on Pro)
      // and every grid cell going through it was the whole overage. Rows
      // without one fall back: photos to the full-size image (expo-image
      // downsamples on decode), videos to the on-device frame loop below.
      const uploadedThumbUrl = m.thumbnail_key ? signedUrlMap![m.thumbnail_key] : undefined;
      return {
        id: m.id,
        storage_key: m.storage_key,
        uploader_id: m.uploader_id,
        uploaded_at: m.uploaded_at,
        mediaType: m.media_type,
        signedUrl,
        thumbSignedUrl: m.media_type === 'photo' ? uploadedThumbUrl : undefined,
        thumbnailUri: m.media_type === 'video' ? uploadedThumbUrl : undefined,
        altSignedUrl: m.alt_storage_key ? signedUrlMap![m.alt_storage_key] : undefined,
        altStorageKey: m.alt_storage_key ?? undefined,
        caption: m.caption ?? null,
      };
    });

    setPhotos(items);

    // Start pulling the first screenful of bytes immediately, in parallel,
    // rather than waiting for each grid cell to mount and request its own.
    // At unlock this overlaps with the reveal animation, which is the only
    // free time available — the photos genuinely cannot be fetched any
    // earlier (pre-unlock RLS hides the rows, so there are no keys to sign).
    // expo-image dedupes against its own cache, so the cells that mount a
    // moment later hit a warm cache instead of a second network request.
    const warm = items
      .slice(0, GRID_PREFETCH_COUNT)
      .map(i => i.thumbnailUri ?? i.thumbSignedUrl ?? i.signedUrl)
      .filter(Boolean) as string[];
    if (warm.length) {
      // Best-effort: a prefetch failure just means the cell loads normally.
      Image.prefetch(warm).catch(() => {});
    }

    // Fallback for videos uploaded before thumbnail_key existed: generate
    // from the remote signedUrl on-device, memoized per media id so
    // re-entering the screen within the same app session doesn't re-decode
    // every video to grab a frame again. Native only — matches the existing
    // limitation of VideoThumbnails.getThumbnailAsync.
    if (Platform.OS !== 'web') {
      for (const item of items) {
        if (item.mediaType === 'video' && item.signedUrl && !item.thumbnailUri) {
          const thumbCacheKey = `videoThumb:${item.id}`;
          // Longer TTL than the default 15min — the generated frame is a
          // local file with no server-side expiry, only OS temp-dir cleanup
          // risk over a long session.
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

  // Apply a freshly-fetched capsule row and, if it JUST transitioned to
  // unlocked while this screen was open, run the same reveal + media refresh the
  // realtime handler does. Detecting the transition on ANY refetch (not only via
  // the realtime event) is what makes unlock reliable when that event is missed —
  // app backgrounded at the unlock minute, socket dropped, cron lag, etc.
  function applyCapsule(fresh: Capsule) {
    const was = prevStatusRef.current;
    prevStatusRef.current = fresh.status;
    // A realtime `postgres_changes` UPDATE payload's `payload.new` is the
    // bare `capsules` table row — it structurally cannot carry the `owner`
    // PostgREST embed that only load()'s own `.select()` fetches. A plain
    // `setCapsule(fresh)` replace here silently dropped that embed on ANY
    // realtime UPDATE (title edit, unlock, a live-activity flip, ...),
    // which downgraded `ownerTier` (derived from `capsule.owner` on every
    // render) to 'free' for the rest of the session. Merge instead, so a
    // bare row preserves the previously-fetched owner while a `fresh` that
    // genuinely carries its own `owner` (load()'s rows) still wins.
    setCapsule(prev => mergeCapsuleUpdate(prev, fresh));
    if (fresh.status === 'unlocked' && was !== null && was !== 'unlocked') {
      triggerReveal();
      // Surprise-mode owners couldn't read media rows pre-unlock (RLS), so a
      // cached "empty" media list must not survive past unlock.
      cache.invalidate(`signedUrls:${capsuleId}`, `media:${capsuleId}`);
      fetchPhotos(true);
    }
  }

  async function load() {
    setCurrentUserId(sessionStore.get()?.user.id ?? '');

    // fetchPhotos() only needs capsuleId — it has no dependency on the
    // capsule/members result, so run it in the same wave instead of
    // awaiting it afterward.
    const [capsuleRes, membersRes] = await Promise.all([
      supabase.from('capsules').select('id, owner_id, title, description, status, unlock_at, unlock_mode, owner_preview_locked, contribution_lock_at, contribution_start_at, created_at, archived_at, occasion, superlative_voting_closes_at, superlative_voting_finalized_at, live_activity_enabled, owner:users!capsules_owner_id_fkey(subscription_tier)').eq('id', capsuleId).single(),
      supabase
        .from('capsule_members')
        .select('user_id, role, joined_at, archived_at, checkin_at, live_activity_override, users(display_name, avatar_url)')
        .eq('capsule_id', capsuleId),
      fetchPhotos(),
    ]);

    if (capsuleRes.error) {
      setError('Failed to load capsule.');
    } else {
      setError('');
      applyCapsule(capsuleRes.data as unknown as Capsule);
    }

    if (membersRes.data) setMembers(membersRes.data as MemberRow[]);

    cache.set(`capsule:${capsuleId}`, {
      capsule: capsuleRes.data,
      members: membersRes.data,
    });
  }

  useEffect(() => {
    setCurrentUserId(sessionStore.get()?.user.id ?? '');
    const userId = sessionStore.get()?.user.id;
    const cached = cache.get<{ capsule: any; members: any }>(`capsule:${capsuleId}`);
    if (cached) {
      if (cached.capsule) { setCapsule(cached.capsule); prevStatusRef.current = cached.capsule.status; }
      if (cached.members) setMembers(cached.members as MemberRow[]);
      setLoading(false);
      load();
      // Warm cache: lock status is known synchronously — skip the prefetch
      // entirely if Awards won't even render for this capsule.
      if (cached.capsule?.status === 'unlocked') {
        fetchAwardsData(capsuleId, userId).catch(() => {});
      }
    } else {
      load().finally(() => setLoading(false));
      // Cold cache: fire Awards' own fetch at t0, in parallel with load(),
      // instead of letting AwardsSection only start it once it finally
      // mounts behind the loading gate above — that stacking is why Awards
      // always took much longer than everything else. Lock status isn't
      // knowable yet here, so this fires speculatively; the underlying
      // queries are cheap (~2ms) and harmless if the capsule turns out
      // locked. Not awaited — must not extend how long the skeleton shows.
      fetchAwardsData(capsuleId, userId).catch(() => {});
    }
  }, [capsuleId]);

  // `capsule:${capsuleId}` (capsule + members) has no cache.subscribe here —
  // unlike the media/signedUrls caches, nothing in this screen re-fetches it
  // in response to cache.invalidate while mounted. ManageMembersScreen (and
  // anything else that mutates capsule_members) invalidates that key on
  // success, but this screen only reads it once, above, on mount. Re-fetch
  // on every focus after the first (which the mount effect above already
  // covers) so navigating back from ManageMembers picks up member changes.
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
    // mounted twice (add-media replaces Preview with a second CapsuleDetail on
    // top of the first) the second mount would grab the first's already-
    // subscribed channel and `.on()` throws "cannot add postgres_changes
    // callbacks after subscribe()". On iOS 26 that error escalated into a
    // native heap-corruption crash (see CLAUDE.md "Native Patches"). The name
    // is only a client-side label — event filtering lives in the `.on()`
    // config — so a unique suffix costs nothing.
    const channel = supabase
      .channel(`capsule-${capsuleId}-${randomUUID()}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'capsules', filter: `id=eq.${capsuleId}` },
        (payload) => {
          // applyCapsule drives the reveal + media refresh on an active→unlocked
          // transition (and is a no-op reveal for other edits).
          applyCapsule(payload.new as Capsule);
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [capsuleId]);

  // Fallbacks for a MISSED realtime unlock (the "only unlocks after refreshing"
  // bug): realtime events aren't delivered while the app is backgrounded, and a
  // dropped socket won't replay them. Reconcile from the server instead.
  // 1) On app foreground, refetch — catches a capsule that flipped while away.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') load();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capsuleId]);

  // 2) While foregrounded and still locked (time/both mode), poll toward the
  //    unlock moment and briefly past it (the cron flips status up to ~60s after
  //    unlock_at) until the server confirms the flip. Stops once unlocked.
  useEffect(() => {
    if (!capsule || capsule.status === 'unlocked' || capsule.unlock_mode === 'proximity') return;
    let id: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const schedule = () => {
      if (cancelled) return;
      const untilUnlock = new Date(capsule.unlock_at).getTime() - Date.now();
      // Wake ~at unlock time if it's ahead; otherwise re-check every 15s.
      const delay = untilUnlock > 1000 ? untilUnlock + 1000 : 15_000;
      id = setTimeout(() => { tick().finally(schedule); }, Math.min(delay, 23 * 60 * 60 * 1000));
    };
    // Once the moment has arrived, don't just re-read and hope the cron has
    // run — ask the server to do the flip now. claim_capsule_unlock re-checks
    // unlock_at against the SERVER clock, so this can't open anything early;
    // it only removes the 0-60s wait for the cron's next tick, which was by
    // far the largest part of perceived unlock latency. 'time' mode only —
    // 'both' still needs everyone physically present (check_in's job).
    const tick = async () => {
      const due = new Date(capsule.unlock_at).getTime() <= Date.now();
      if (due && capsule.status === 'active' && capsule.unlock_mode === 'time') {
        const { data: newStatus, error } = await supabase.rpc('claim_capsule_unlock', {
          p_capsule_id: capsuleId,
        });
        // A failure here is not user-facing: the cron is still coming, so this
        // degrades to exactly the old behaviour rather than to a broken screen.
        if (error) reportError(error, { where: 'CapsuleDetail.claimUnlock', extra: { capsuleId } });
        else if (newStatus === 'unlocked') {
          // Reveal straight off the RPC result — waiting for the realtime echo
          // or the next load() would give back the latency just saved.
          applyCapsule({ ...capsule, status: 'unlocked' });
          return;
        }
      }
      await load();
    };
    schedule();
    return () => { cancelled = true; clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capsule?.status, capsule?.unlock_at, capsule?.unlock_mode]);

  // Route picks through the same Preview carousel camera/share uploads use —
  // gives library/camera adds here per-item captions and the shared resize
  // pipeline, instead of enqueuing straight to the upload queue with neither.
  // targetCapsuleId preselects (not locks) this capsule in Preview's chip
  // list, so confirming lands back here without the user re-picking it.
  //
  // Carries each asset's real mediaType (photo vs video) — GAPS.md #1: the
  // pickers used to request Images-only, so a video already sitting in the
  // camera roll (weddings, baby videos — exactly the flagship personas) was
  // invisible here even though the rest of the pipeline (upload queue,
  // storage, viewer, upload-time thumbnails) already supports it.
  function goToPreview(assets: ImagePicker.ImagePickerAsset[]) {
    if (assets.length === 0) return;
    // Pro gate: this screen only ever targets its own capsule, so the whole
    // batch is blocked up front (v1 — no partial fill) rather than letting it
    // reach Preview's per-capsule check just to fail there. Keyed off the
    // OWNER's tier, not the acting user's — see proGateHit.
    const photoCap = limitsForTier(ownerTier).photosPerCapsule;
    if (mediaCount + assets.length > photoCap) {
      proGateHit({
        currentUserIsHost: isOwner,
        guestMessage: `This capsule is full — free capsules hold up to ${photoCap} photos.`,
        title: 'This capsule is full',
        ownerMessage: 'Capsule Pro raises the limit to 1000 photos.',
      });
      return;
    }
    setUploadError('');
    setShowPickerOptions(false);
    navigation.navigate('Preview', {
      media: assets.map(a => ({
        uri: a.uri,
        mediaType: a.type === 'video' ? ('video' as const) : ('photo' as const),
        // Real picker mimeType, when present — lets uploadQueue derive a
        // coherent storage-key extension/Content-Type (e.g. a web-picked
        // .webm/.ogg video) instead of always defaulting to video/mp4.
        mimeType: a.mimeType ?? undefined,
        // Video length when known, so Preview can length-gate (Task 5).
        durationMs: a.type === 'video' ? assetDurationMs(a) : undefined,
      })),
      source: 'camera',
      targetCapsuleId: capsuleId,
    });
  }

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

  async function pickFromLibrary() {
    // No permission prompt: launchImageLibraryAsync uses the iOS PHPicker (and the
    // Android Photo Picker), which run out-of-process and return only the items the
    // user explicitly selects — so no library-access dialog is required. Requesting
    // permission first just added a slow, confusing prompt that made it look like you
    // couldn't add media. (Matches the avatar pickers in Onboarding/Profile.)
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      quality: 0.8,
    }).catch((err: unknown) => {
      // iCloud-only items reject with PHPhotosErrorDomain 3164 when they can't
      // be downloaded (REACT-NATIVE-3). Tell the user; only report the rest.
      if (!isICloudPickerError(err)) reportError(err, { where: 'CapsuleDetail.pickFromLibrary' });
      toast.error(pickerErrorMessage(err));
      return null;
    });
    if (!result || result.canceled) return;
    // Over-cap videos are no longer dropped here — they pass through to
    // Preview unchanged (with durationMs set above), where the length gate +
    // trim sheet handle them (Task 5).
    goToPreview(result.assets);
  }

  // "Open Camera" routes to the in-app camera (Camera tab) rather than the
  // system camera — the in-app camera is the product surface (dual mode,
  // hold-to-record, hands-free lock) and its own 2-minute cap already applies.
  // targetCapsuleId threads through CameraScreen → Preview so the capture
  // comes back with this capsule preselected.
  function openInAppCamera() {
    setShowPickerOptions(false);
    navigation.navigate('Tabs', { screen: 'Camera', params: { targetCapsuleId: capsuleId } });
  }

  if (loading) {
    if (timedOut) {
      return (
        <SafeAreaView style={styles.container}>
          <TouchableOpacity style={styles.topBar} onPress={goBack}>
            <Text style={[styles.backText, { color: accentColor }]}>← Back</Text>
          </TouchableOpacity>
          <RetryPrompt onRetry={() => { resetTimeout(); load().finally(() => setLoading(false)); }} />
        </SafeAreaView>
      );
    }
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.topBar}>
          <TouchableOpacity onPress={goBack}>
            <Text style={[styles.backText, { color: accentColor }]}>← Back</Text>
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          {/* Same key and place as in the loaded screen, so it isn't remounted. */}
          <View key="cover" style={styles.cover} onLayout={() => capsuleMorph.arrived()}>
            {cardLook ? <CapsuleCover look={cardLook} /> : <SkeletonBox width={COVER_SIZE} height={COVER_SIZE} borderRadius={COVER_RADIUS} />}
          </View>
          <Late after={cardLook ? 600 : 0} style={styles.sections}>
          {/* Title + description */}
          <SkeletonBox width="65%" height={22} borderRadius={8} style={{ alignSelf: 'center' }} />
          <SkeletonText lines={2} lineHeight={14} gap={8} style={{ marginTop: 8, paddingHorizontal: 24 }} />
          {/* Countdown ring placeholder */}
          <View style={{ alignItems: 'center', marginVertical: 20 }}>
            <SkeletonCircle size={160} />
          </View>
          {/* Members section */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <SkeletonBox width={80} height={14} borderRadius={6} />
          </View>
          <SkeletonMemberRow />
          <SkeletonMemberRow />
          {/* Media section */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, marginBottom: 8 }}>
            <SkeletonBox width={60} height={14} borderRadius={6} />
          </View>
          <SkeletonMediaGrid count={3} />
          </Late>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (error || !capsule) {
    return (
      <SafeAreaView style={styles.container}>
        <TouchableOpacity style={styles.topBar} onPress={goBack}>
          <Text style={[styles.backText, { color: accentColor }]}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.errorText}>{error || 'Capsule not found.'}</Text>
      </SafeAreaView>
    );
  }

  const isLocked = capsule.status !== 'unlocked';
  const timeLeft = isLocked ? getTimeLeft(capsule.unlock_at) : null;
  const unlockDate = new Date(capsule.unlock_at).toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric',
  });
  const unlockTime = new Date(capsule.unlock_at).toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit',
  });

  const isOwner = capsule.owner_id === currentUserId;
  // Owner's subscription tier, embedded via the capsules.owner_id FK — drives
  // Pro-tier limit enforcement (see src/lib/tierLimits.ts). Falls back to
  // 'free' when the embed is absent (fail safe, mirrors limitsForTier()).
  const ownerTier: string = (capsule as any).owner?.subscription_tier ?? 'free';
  const myMember = members.find(m => m.user_id === currentUserId);
  const myRole = myMember?.role ?? null;
  // Archive is per-member (stamps the caller's own capsule_members.archived_at
  // — never affects what other members see). set_capsule_archived requires a
  // joined member row, so pending invitees (joined_at null) can't archive.
  const canArchive = myMember?.joined_at != null;
  // Surprise mode: even the owner is locked out of previewing until unlock.
  const firstShot = photos[0];
  const firstShotUrl = firstShot?.mediaType === 'video' ? firstShot.thumbnailUri : (firstShot?.thumbSignedUrl ?? firstShot?.signedUrl);
  const coverLook: CoverLook = {
    colors: paletteFor(capsule.id).tile,
    icon: !isLocked ? 'opened' : capsule.unlock_mode === 'proximity' ? 'together' : 'lock',
    // Keep the card's photo: swapping it after landing would be a visible jump.
    cover: isLocked ? null : cardLook?.cover ?? (firstShotUrl ? { url: firstShotUrl } : null),
  };
  const canSeePhotos = !isLocked || (isOwner && !capsule.owner_preview_locked);
  const contributionLocked = capsule.contribution_lock_at
    ? new Date(capsule.contribution_lock_at) <= new Date()
    : false;
  // Unlike contributionLocked (owner-exempt, by design — see CLAUDE.md),
  // the start-date gate applies to everyone including the owner: the whole
  // premise is that the event hasn't happened yet, so there's nothing real
  // for anyone to upload before then.
  const notStartedYet = capsule.contribution_start_at
    ? new Date(capsule.contribution_start_at) > new Date()
    : false;
  const canUpload = !notStartedYet && (isOwner || (myRole === 'contributor' && !contributionLocked));
  const existingMemberIds = members.map(m => m.user_id);

  const liveActivitySupported = isLiveActivitySupported();
  // The capsule is "live" exactly when it's inside its contribution window —
  // the same window the Live Activity itself runs for.
  const deadlineRaw = capsule.contribution_lock_at ?? capsule.unlock_at;
  const liveActivityWindowOpen =
    !notStartedYet &&
    capsule.status !== 'unlocked' &&
    !!deadlineRaw &&
    new Date(deadlineRaw) > new Date();
  const liveActivityOn =
    myMember?.live_activity_override ?? capsule.live_activity_enabled ?? false;

  // Writes the caller's own per-member override. This is the single choke
  // point for the setting, so a tier gate could later be added here alone.
  async function handleToggleLiveActivity(next: boolean) {
    if (!currentUserId) return;
    // Narrows `capsule` for the rest of this (nested) function — TS control
    // flow narrowing from the top-level `if (!capsule) return` guard above
    // doesn't cross into a nested function's closure, even though this
    // handler can only ever be invoked while that guard has already passed
    // (the Switch it's wired to only renders once `capsule` is set).
    if (!capsule) return;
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

    // Turning it on should show the card now, not wait for the next mount/
    // foreground reconcile — mirrors the OFF branch above exactly. This
    // handler only runs when the row is rendered, which already requires
    // liveActivityWindowOpen, so no eligibility/window logic is duplicated
    // here (see FIX 4 in the final review). Fire-and-forget, same as OFF.
    if (next) {
      startLiveActivity({
        capsuleId,
        title: capsule.title,
        accentHex: accentColor,
        windowStartMs: new Date(capsule.contribution_start_at ?? (capsule as any).created_at).getTime(),
        deadlineMs: new Date(deadlineRaw!).getTime(),
        photoCount: mediaCount,
        memberCount: members.filter(m => m.joined_at !== null).length,
      }).catch(err =>
        reportError(err, { where: 'CapsuleDetail.startLiveActivity' })
      );
    }

    // Snapshot the write generation. Two in-flight writes from a rapid
    // double-tap of the Switch can resolve out of order over the network —
    // JS single-threadedness only rules out a same-tick race, not two
    // already-in-flight requests completing in reverse order. If a newer
    // toggle has since started (myGeneration no longer matches the live
    // counter when this write resolves), this invocation's result is stale:
    // it must not restore state or invalidate cache on behalf of an intent
    // the user has already replaced. Mirrors uploadQueue.ts's
    // cacheGeneration guard.
    const myGeneration = ++liveActivityGenRef.current;

    const { error } = await supabase
      .from('capsule_members')
      // Only live_activity_override is written here. capsule_members has no
      // table-wide UPDATE grant (July 2026 audit hardening) — the column grant
      // added in this feature's migration is what makes this write legal.
      .update({ live_activity_override: next })
      .eq('capsule_id', capsuleId)
      .eq('user_id', currentUserId);

    if (liveActivityGenRef.current !== myGeneration) {
      // Superseded by a later toggle. The user has already expressed a
      // newer intent — restoring `previous` here or toasting about this
      // stale request would clobber/confuse them over something they've
      // already changed their mind about. Still worth a silent report if
      // the write actually failed, since it's otherwise an error nobody
      // ever sees.
      if (error) reportError(error, { where: 'CapsuleDetail.handleToggleLiveActivity.superseded' });
      return;
    }

    if (error) {
      setMembers(prev =>
        prev.map(m => (m.user_id === currentUserId ? { ...m, live_activity_override: previous } : m))
      );
      toast.error("Couldn't save that — try again.");
      return;
    }

    cache.invalidate(`capsule:${capsuleId}`);
  }

  async function handleExport() {
    if (ownerTier !== 'pro') {
      proGateHit({
        currentUserIsHost: true,
        title: 'Export your capsule',
        ownerMessage: 'Upgrade to Capsule Pro to download this whole capsule as a zip.',
        guestMessage: '',
      });
      return;
    }
    const items: ExportItem[] = photos
      .filter(p => !!p.signedUrl)
      .map((p, i) => {
        const ext = p.mediaType === 'video' ? 'mp4' : 'jpg';
        return { url: p.signedUrl as string, filename: `${String(i + 1).padStart(3, '0')}.${ext}` };
      });
    if (items.length === 0) { toast.error('Nothing to export yet.'); return; }
    cancelExportRef.current = false;
    setExportProgress({ done: 0, total: items.length });
    setExporting(true);
    try {
      await exportCapsule({
        title: capsule?.title ?? '',
        items,
        onProgress: (done, total) => setExportProgress({ done, total }),
        shouldCancel: () => cancelExportRef.current,
      });
    } catch (e: any) {
      // A user-initiated cancel (see EXPORT_CANCELLED) isn't a failure — stay silent.
      if (e?.message === 'export-cancelled') {
        toast.show('Export canceled.');
      } else {
        toast.error(e?.message ? `Export failed: ${e.message}` : 'Export failed. Try again.');
      }
    } finally {
      setExporting(false);
    }
  }

  // Rendered inside MediaGalleryModal while the gallery is open, at the top
  // level otherwise. RN on iOS presents a Modal from the view controller that
  // owns its host view, so a top-level viewer presents from the screen's
  // controller — which is already presenting the gallery (UIKit refuses the
  // second presentation), or, if the gallery is closed in the same tap, still
  // mid-dismiss (also refused). Either way RN marks the viewer presented and
  // never retries, so a gallery tap did nothing until the gallery was closed.
  // Nested, it presents from the gallery's controller, and closing it lands
  // back on the gallery.
  const viewer = activeMediaIndex !== null && (
    <MediaViewerModal
      items={photos}
      startIndex={activeMediaIndex}
      capsuleId={capsuleId}
      currentUserId={currentUserId}
      onClose={() => setActiveMediaIndex(null)}
      onCaptionSave={(itemId, caption) => {
        setPhotos(prev => prev.map(p => p.id === itemId ? { ...p, caption } : p));
      }}
    />
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={goBack}>
          <Text style={[styles.backText, { color: accentColor }]}>← Back</Text>
        </TouchableOpacity>
        {isOwner && isLocked && (
          <TouchableOpacity
            style={styles.editBtn}
            onPress={() => navigation.navigate('EditCapsule', { capsuleId: capsule.id })}
          >
            <Ionicons name="pencil-outline" size={18} color={accentColor} />
            <Text style={[styles.editBtnText, { color: accentColor }]}>Edit</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={accentColor}
          />
        }
      >
        <View key="cover" style={styles.cover} onLayout={() => capsuleMorph.arrived()}>
          <CapsuleCover look={coverLook} />
        </View>
        <Enter enabled={!tourActive} style={styles.sections}>
        <View style={styles.hero}>
          <View style={[styles.statusBadge, !isLocked && styles.statusBadgeUnlocked]}>
            <Text style={[styles.statusText, !isLocked && styles.statusTextUnlocked]}>
              {capsule.status.toUpperCase()}
            </Text>
          </View>
          <Text style={styles.title}>{capsule.title}</Text>
          {capsule.description ? (
            <Text style={styles.description}>{capsule.description}</Text>
          ) : null}
        </View>

        {isLocked ? (
          <>
            {capsule.unlock_mode !== 'proximity' && (
              <View ref={countdownTourRef} collapsable={false}>
                <CountdownRing unlockAt={capsule.unlock_at} startAt={capsule.contribution_start_at} createdAt={(capsule as any).created_at} />
              </View>
            )}
            {capsule.unlock_mode !== 'time' && (
              <CheckInCard
                capsuleId={capsuleId}
                accentColor={accentColor}
                dateGate={capsule.unlock_mode === 'both' && new Date(capsule.unlock_at) > new Date()}
                initialCheckedIn={
                  !!myMember?.checkin_at &&
                  Date.now() - new Date(myMember.checkin_at).getTime() < CHECKIN_WINDOW_MS
                }
                onUnlocked={load}
              />
            )}
          </>
        ) : (
          <View style={styles.timeCard}>
            <Text style={styles.timeLabel}>Unlocked</Text>
            <Text style={styles.timeDate}>{unlockDate} at {unlockTime}</Text>
          </View>
        )}

        {/* Pre-unlock default-awards management. AwardsSection itself only
            renders post-unlock (defaults become ordinary live categories
            there), so this is the owner's one chance to review/regenerate
            them — the RPC refuses changes once status flips to 'unlocked'. */}
        {isOwner && isLocked && (
          <View ref={awardsTourRef} collapsable={false}>
            <DefaultAwardsCard
              mode="manage"
              capsuleId={capsule.id}
              occasion={capsule.occasion}
            />
          </View>
        )}

        {/* Members */}
        <View style={styles.sectionRow}>
          <Text style={styles.sectionTitle}>Members</Text>
          {isOwner && (
            <View style={styles.memberActions}>
              <TouchableOpacity
                style={styles.manageBtn}
                onPress={() => navigation.navigate('ManageMembers', { capsuleId })}
              >
                <Text style={styles.manageBtnText}>Manage</Text>
              </TouchableOpacity>
              <TouchableOpacity ref={inviteTourRef} style={[styles.inviteBtn, { backgroundColor: `${accentColor}20` }]} onPress={() => setShowInvite(true)}>
                <Text style={[styles.inviteBtnText, { color: accentColor }]}>+ Invite</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Compact avatar cluster — tap to see full list */}
        <TouchableOpacity
          style={styles.memberCluster}
          activeOpacity={0.7}
          onPress={() => setShowMembersSheet(true)}
        >
          <View style={styles.memberAvatarRow}>
            {members.slice(0, 5).map((m, i) => (
              <View
                key={m.user_id}
                style={[
                  styles.memberBubbleWrap,
                  { zIndex: 5 - i },
                  m.joined_at === null && styles.memberBubblePending,
                ]}
              >
                <Avatar
                  url={m.users?.avatar_url ?? null}
                  name={m.users?.display_name ?? '?'}
                  size={34}
                />
              </View>
            ))}
            {members.length > 5 && (
              <View style={[styles.memberBubbleWrap, styles.memberOverflow]}>
                <Text style={styles.memberOverflowText}>+{members.length - 5}</Text>
              </View>
            )}
          </View>
          <Text style={styles.memberCountLabel}>
            {members.length} {members.length === 1 ? 'member' : 'members'}
          </Text>
        </TouchableOpacity>

        {justCreated && !inviteNudgeDismissed && members.length === 1 && (
          <View style={[styles.inviteNudge, { borderColor: `${accentColor}40`, backgroundColor: `${accentColor}10` }]}>
            <Ionicons name="people-outline" size={22} color={accentColor} />
            <View style={styles.inviteNudgeTextWrap}>
              <Text style={styles.inviteNudgeTitle}>Invite people</Text>
              <Text style={styles.inviteNudgeSub}>Capsules are better together — nothing to unlock alone.</Text>
            </View>
            <TouchableOpacity
              style={[styles.inviteNudgeBtn, { backgroundColor: accentColor }]}
              onPress={() => setShowInvite(true)}
            >
              <Text style={[styles.inviteNudgeBtnText, { color: onAccentColor }]}>Invite</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.inviteNudgeClose}
              onPress={() => setInviteNudgeDismissed(true)}
              accessibilityLabel="Dismiss invite prompt"
              accessibilityRole="button"
              hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
            >
              <Ionicons name="close" size={16} color="#888888" />
            </TouchableOpacity>
          </View>
        )}

        {/* Post-unlock Pro upsell — the "moment of success" gate. Shown to a
            non-Pro owner on an unlocked capsule; tapping opens the hosted
            paywall. Native-only; dismissal persists per-capsule. */}
        {/* !entitlementsLoading: don't pitch Pro to someone whose tier we
            haven't resolved — they may already own it. */}
        {Platform.OS !== 'web' && isOwner && !entitlementsLoading && !isPro && capsule.status === 'unlocked' && !proNudgeDismissed && (
          <View style={[styles.inviteNudge, { borderColor: `${accentColor}40`, backgroundColor: `${accentColor}10` }]}>
            <Ionicons name="sparkles" size={22} color={accentColor} />
            <View style={styles.inviteNudgeTextWrap}>
              <Text style={styles.inviteNudgeTitle}>Keep it forever with Pro</Text>
              <Text style={styles.inviteNudgeSub}>Longer videos and unlimited capsules.</Text>
            </View>
            <TouchableOpacity
              style={[styles.inviteNudgeBtn, { backgroundColor: accentColor }]}
              onPress={() => presentPaywall()}
            >
              <Text style={[styles.inviteNudgeBtnText, { color: onAccentColor }]}>Upgrade</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.inviteNudgeClose}
              onPress={dismissProNudge}
              accessibilityLabel="Dismiss Pro upgrade prompt"
              accessibilityRole="button"
              hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
            >
              <Ionicons name="close" size={16} color="#888888" />
            </TouchableOpacity>
          </View>
        )}

        {/* Media */}
        <View style={styles.sectionRow}>
          <Text style={styles.sectionTitle}>Media</Text>
          <View style={styles.mediaHeaderRight}>
            {photos.length > 0 && canSeePhotos && (
              <Text style={styles.photoCount}>{photos.length}</Text>
            )}
            {isOwner && capsule.status === 'unlocked' && isExportSupported() && photos.length > 0 && (
              <TouchableOpacity
                onPress={handleExport}
                disabled={exporting}
                hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }}
                style={styles.exportBtn}
                accessibilityRole="button"
                accessibilityLabel="Export capsule as zip"
              >
                <Ionicons name="download-outline" size={18} color={accentColor} />
                <Text style={[styles.exportBtnText, { color: accentColor }]}>Export</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {canSeePhotos && uploadTasks.length > 0 && (
          <View style={styles.pendingGrid}>
            {uploadTasks.map(t => (
              <View key={t.id} style={styles.pendingThumb}>
                {t.mediaType === 'photo' ? (
                  <Image source={t.uri} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <View style={[StyleSheet.absoluteFill, styles.pendingVideoBg]}>
                    <Ionicons name="videocam" size={20} color="#666666" />
                  </View>
                )}
                {t.status === 'uploading' ? (
                  <View style={styles.pendingOverlay}>
                    <LoadingBrand size="small" color="#FFFFFF" />
                  </View>
                ) : (
                  <View style={[styles.pendingOverlay, styles.failedOverlay]}>
                    <TouchableOpacity
                      style={styles.failedRetry}
                      onPress={() => uploadQueue.retry(t.id)}
                      hitSlop={6}
                    >
                      <Ionicons name="refresh" size={18} color="#FFFFFF" />
                      <Text style={styles.failedRetryText}>Retry</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.failedDismiss}
                      onPress={() => uploadQueue.dismiss(t.id)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Dismiss failed upload"
                    >
                      <Ionicons name="close" size={13} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ))}
          </View>
        )}

        {canSeePhotos ? (
          photos.length > 0 ? (
            <>
              <View style={styles.photoGrid}>
                {photos.slice(0, 3).map((p, index) => {
                  const isLast = index === 2 && photos.length > 3;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      testID={`capsule-thumb-${index}`}
                      style={styles.photoThumb}
                      activeOpacity={0.8}
                      onPress={() => isLast ? setShowGallery(true) : setActiveMediaIndex(index)}
                    >
                      {(p.mediaType === 'photo' || p.thumbnailUri) && (
                        <Image
                          source={{
                            uri: p.mediaType === 'video' ? p.thumbnailUri : (p.thumbSignedUrl ?? p.signedUrl),
                            // Same `:thumb`/`:full` split as the gallery grid and viewer above —
                            // keeps this thumbnail-resolution load from colliding with the
                            // full-screen viewer's cache slot for the same storage_key.
                            cacheKey: p.mediaType === 'video' ? undefined : `${p.storage_key}:${p.thumbSignedUrl ? 'thumb' : 'full'}`,
                          }}
                          style={StyleSheet.absoluteFill}
                          contentFit="cover"
                          transition={200}
                        />
                      )}
                      {p.mediaType === 'video' && !isLast && (
                        <View style={styles.playOverlay}>
                          <Ionicons name="play" size={22} color="#fff" />
                        </View>
                      )}
                      {isLast && (
                        <View style={styles.moreOverlay}>
                          <Text style={styles.moreText}>+{photos.length - 2}</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
              {photos.length > 3 && (
                <TouchableOpacity
                  style={styles.viewAllBtn}
                  onPress={() => setShowGallery(true)}
                >
                  <Text style={[styles.viewAllText, { color: accentColor }]}>See all {photos.length}</Text>
                </TouchableOpacity>
              )}
            </>
          ) : uploadTasks.length === 0 ? (
            <View style={styles.emptyPhotos}>
              <Ionicons name="camera-outline" size={32} color="#555555" />
              <Text style={styles.emptyPhotosText}>No media yet</Text>
            </View>
          ) : null
        ) : (
          <View style={styles.lockedBox}>
            <Ionicons name="lock-closed-outline" size={32} color="#555555" />
            <Text style={styles.lockedText}>Media reveals on {unlockDate}</Text>
            {isOwner && capsule.owner_preview_locked && (
              <Text style={styles.lockedHint}>Hidden from you too — you chose to keep it a surprise.</Text>
            )}
            {mediaCount > 0 && (
              <Text style={[styles.lockedCount, { color: accentColor }]}>{mediaCount} {mediaCount === 1 ? 'memory' : 'memories'} waiting</Text>
            )}
            {uploadTasks.length > 0 && (
              <Text style={styles.lockedUploading}>
                {uploadTasks.length} uploading…
              </Text>
            )}
          </View>
        )}

        {/* Pre-start card — shown instead of upload controls when the
            capsule's start date hasn't arrived yet. */}
        {notStartedYet && (myRole === 'contributor' || isOwner) && (
          <View style={styles.startsBox}>
            <Ionicons name="calendar-outline" size={28} color="#555555" />
            <Text style={styles.startsText}>
              Capsule starts {new Date(capsule.contribution_start_at!).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
            </Text>
            <Text style={styles.startsHint}>Media can be added once it starts</Text>
          </View>
        )}

        {/* Lock-screen countdown, shown only while this capsule is actually
            live — that's when the setting is meaningful and discoverable. */}
        {liveActivitySupported && liveActivityWindowOpen && (
          <View style={styles.liveActivityRow}>
            <Ionicons
              name="phone-portrait-outline"
              size={20}
              color={liveActivityOn ? accentColor : '#555555'}
            />
            <View style={styles.liveActivityTextWrap}>
              <Text style={styles.liveActivityTitle}>Lock screen countdown</Text>
              <Text style={styles.liveActivitySub}>
                {liveActivityOn
                  ? 'Time left to add photos shows on your lock screen.'
                  : 'Off for this capsule on this phone.'}
              </Text>
            </View>
            <Switch
              value={liveActivityOn}
              onValueChange={handleToggleLiveActivity}
              accessibilityLabel="Lock screen countdown"
              trackColor={{ false: '#2A2A2A', true: accentColor }}
              thumbColor="#FFFFFF"
              ios_backgroundColor="#2A2A2A"
            />
          </View>
        )}

        {/* Upload controls */}
        {canUpload && (
          <View style={styles.uploadArea}>
            {uploadError ? <Text style={styles.uploadError}>{uploadError}</Text> : null}

            {uploading ? (
              <View style={styles.uploadingCol}>
                <View style={styles.uploadingRow}>
                  <LoadingBrand size="medium" color={accentColor} />
                  <Text style={styles.uploadingText}>
                    Uploading {uploadProgress.done}/{uploadProgress.total}…
                  </Text>
                </View>
                <ProgressBar
                  progress={uploadProgress.total > 0 ? uploadProgress.done / uploadProgress.total : 0}
                  color={accentColor}
                />
              </View>
            ) : showPickerOptions ? (
              <View style={styles.pickerOptions}>
                <TouchableOpacity style={styles.pickerBtn} onPress={openInAppCamera}>
                  <Ionicons name="camera-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.pickerBtnText}>Open Camera</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.pickerBtn} onPress={pickFromLibrary}>
                  <Ionicons name="images-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.pickerBtnText}>Camera Roll</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.pickerCancelBtn}
                  onPress={() => setShowPickerOptions(false)}
                >
                  <Text style={styles.pickerCancelText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                ref={addMediaTourRef}
                style={[styles.addPhotoBtn, { backgroundColor: accentColor }]}
                onPress={() => { setUploadError(''); setShowPickerOptions(true); }}
              >
                <Text style={[styles.addPhotoBtnText, { color: onAccentColor }]}>+ Add Media</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {!isLocked && (
          <AwardsSection
            capsuleId={capsuleId}
            joinedMemberCount={members.filter(m => m.joined_at !== null).length}
            members={members
              .filter(m => m.joined_at !== null && m.users !== null)
              .map(m => ({
                user_id: m.user_id,
                display_name: m.users?.display_name ?? 'Member',
                avatar_url: m.users?.avatar_url ?? null,
              }))}
            media={photos.map(p => ({
              id: p.id,
              mediaType: p.mediaType,
              signedUrl: p.signedUrl,
              thumbSignedUrl: p.thumbSignedUrl,
              thumbnailUri: p.thumbnailUri,
            }))}
            votingClosesAt={(capsule as any).superlative_voting_closes_at ?? null}
            votingFinalizedAt={(capsule as any).superlative_voting_finalized_at ?? null}
            onOpenMedia={(mediaId) => {
              const idx = photos.findIndex(p => p.id === mediaId);
              if (idx >= 0) setActiveMediaIndex(idx);
            }}
          />
        )}

        {/* Archive is reversible (Undo below), so it lives outside Danger
            Zone — that label is reserved for Delete. */}
        {canArchive && (
          <View style={styles.archiveSection}>
            <TouchableOpacity
              style={styles.archiveBtn}
              onPress={() => {
                // Optimistic: leave immediately (goBack, not reset — the nav
                // stack shouldn't be wiped for a reversible action), archive
                // in the background. Success offers Undo via the same RPC in
                // reverse; failure surfaces via the global toast wherever the
                // user navigated to.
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
                      ? "Couldn't archive the capsule — try again."
                      : "Couldn't restore the capsule — try again.");
                    return;
                  }
                  cache.invalidate('capsules', 'profile');
                  toast.show(nextArchived ? 'Archived' : 'Restored', {
                    label: 'Undo',
                    onPress: () => {
                      supabase.rpc('set_capsule_archived', {
                        p_capsule_id: capsuleId,
                        p_archived: wasArchived,
                      }).then(({ error: undoError }) => {
                        if (undoError) {
                          toast.error("Couldn't undo — try again.");
                        } else {
                          cache.invalidate('capsules', 'profile');
                          toast.show(wasArchived ? 'Archived' : 'Restored');
                        }
                      });
                    },
                  });
                });
              }}
            >
              <Ionicons name="archive-outline" size={18} color="#888888" />
              <Text style={styles.archiveBtnText}>
                {myMember?.archived_at ? 'Restore Capsule' : 'Archive Capsule'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {isOwner && (
          <View style={styles.dangerZone}>
            <Text style={styles.dangerLabel}>Danger Zone</Text>
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={() => setShowDeleteConfirm(true)}
            >
              <Ionicons name="trash-outline" size={18} color="#FF3B30" />
              <Text style={styles.deleteBtnText}>Delete Capsule</Text>
            </TouchableOpacity>
          </View>
        )}
        </Enter>
      </ScrollView>

      <MediaGalleryModal
        visible={showGallery}
        items={photos}
        onClose={() => setShowGallery(false)}
        onSelect={(index) => setActiveMediaIndex(index)}
      >
        {showGallery && viewer}
      </MediaGalleryModal>

      {!showGallery && viewer}

      {/* Members bottom sheet */}
      {membersSheetMounted && (
      <Modal
        visible={membersSheetMounted}
        transparent
        animationType="none"
        onRequestClose={() => setShowMembersSheet(false)}
      >
        <SafeAreaProvider>
          <TouchableOpacity
            style={styles.sheetBackdrop}
            activeOpacity={1}
            onPress={() => setShowMembersSheet(false)}
          />
          <Animated.View
            style={[styles.sheetContainer, { transform: [{ translateY: membersSheetTranslateY }] }]}
            {...membersSheetPanResponder.panHandlers}
          >
          <SafeAreaView edges={['bottom']}>
            <View style={styles.sheetCard}>
              <View>
                <View style={styles.sheetHandle} />
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>Members</Text>
                  <TouchableOpacity onPress={() => setShowMembersSheet(false)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
                    <Ionicons name="close" size={22} color="#888888" />
                  </TouchableOpacity>
                </View>
              </View>
              {/* Both props are what make swipe-to-dismiss work over the list.
                  Without them, a downward pull at the top rubber-bands the
                  list; its first scroll event makes the ScrollView claim the
                  JS responder, and once it has seen a scroll it refuses to
                  hand over (ScrollView.js _handleResponderTerminationRequest).
                  A quick swipe delivers that scroll event before the sheet's
                  capture handler sees dy > 4, so the sheet never moved. With
                  no bounce there's nothing to scroll at the top, and with
                  the pan responder disabled the list never claims the touch. */}
              <ScrollView
                bounces={false}
                disableScrollViewPanResponder
                showsVerticalScrollIndicator={false}
                scrollEventThrottle={16}
                onScroll={(e) => { membersScrollY.current = e.nativeEvent.contentOffset.y; }}
              >
                {members.map((m, i) => (
                  <TouchableOpacity
                    key={m.user_id}
                    style={styles.sheetMemberRow}
                    onPress={() => {
                      setShowMembersSheet(false);
                      navigation.navigate('PublicProfile', { userId: m.user_id });
                    }}
                  >
                    <View style={m.joined_at === null ? styles.sheetAvatarPending : undefined}>
                      <Avatar
                        url={m.users?.avatar_url ?? null}
                        name={m.users?.display_name ?? '?'}
                        size={40}
                      />
                    </View>
                    <View style={styles.memberInfo}>
                      <Text style={styles.memberName}>{m.users?.display_name ?? 'Member'}</Text>
                      {m.joined_at === null && <Text style={styles.pendingLabel}>pending invite</Text>}
                    </View>
                    {m.role === 'owner' && ownerTier === 'pro' && <ProBadge />}
                    <View style={styles.roleBadge}>
                      <Ionicons name={roleIonicon[m.role] ?? 'person-outline'} size={11} color="#888888" />
                      <Text style={styles.roleText}>{roleLabel[m.role]}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </SafeAreaView>
          </Animated.View>
        </SafeAreaProvider>
      </Modal>
      )}

      {showInvite && (
        <InviteModal
          capsuleId={capsuleId}
          capsuleTitle={capsule?.title ?? ''}
          existingMemberIds={existingMemberIds}
          isOwner={isOwner}
          ownerTier={ownerTier}
          onClose={() => setShowInvite(false)}
          onInvited={load}
        />
      )}

      {showReveal && (
        <Animated.View
          style={[styles.revealOverlay, { opacity: revealOpacity, transform: [{ scale: revealScale }] }]}
          pointerEvents="none"
        >
          <Ionicons name="lock-open-outline" size={64} color="#30D158" />
          <Text style={styles.revealTitle}>It's time!</Text>
          <Text style={styles.revealSub}>Your capsule is now open</Text>
        </Animated.View>
      )}

      <ConfirmModal
        visible={showDeleteConfirm}
        title="Delete Capsule"
        message="This permanently deletes the capsule and all its media. This cannot be undone."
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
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
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4, minHeight: TOP_BAR_HEIGHT,
  },
  backText: { color: '#FF6B35', fontSize: 16, fontWeight: '600' },
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  editBtnText: { color: '#FF6B35', fontSize: 15, fontWeight: '600' },
  scroll: { paddingHorizontal: 24, paddingBottom: 48, gap: 16 },
  cover: { alignSelf: 'center', marginTop: COVER_GAP },
  sections: { gap: 16 },
  hero: { alignItems: 'center', gap: 8 },
  statusBadge: {
    backgroundColor: '#2A2A2A', borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 4,
  },
  statusBadgeUnlocked: { backgroundColor: '#30D15820' },
  statusText: { fontSize: 12, fontWeight: '700', color: '#888888', letterSpacing: 1 },
  statusTextUnlocked: { color: '#30D158' },
  title: { fontSize: 30, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
  description: { fontSize: 16, color: '#888888', lineHeight: 24, textAlign: 'center' },
  timeCard: {
    backgroundColor: '#1A1A1A', borderRadius: 16,
    padding: 20, borderWidth: 1, borderColor: '#2A2A2A', gap: 4,
  },
  timeLabel: { fontSize: 13, color: '#888888', textTransform: 'uppercase', letterSpacing: 0.5 },
  timeDate: { fontSize: 14, color: '#888888' },
  sectionRow: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', marginTop: 8,
  },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  photoCount: { fontSize: 14, color: '#888888' },
  mediaHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  exportBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  exportBtnText: { fontSize: 14, fontWeight: '600' },
  memberActions: { flexDirection: 'row', gap: 8 },
  manageBtn: {
    backgroundColor: '#1A1A1A', borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 6,
    borderWidth: 1, borderColor: '#2A2A2A',
  },
  manageBtnText: { color: '#888888', fontWeight: '600', fontSize: 14 },
  inviteBtn: {
    backgroundColor: '#FF6B3520', borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 6,
  },
  inviteBtnText: { color: '#FF6B35', fontWeight: '700', fontSize: 14 },
  // Compact avatar cluster
  memberCluster: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  memberAvatarRow: { flexDirection: 'row', alignItems: 'center' },
  memberBubbleWrap: {
    marginRight: -10,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: '#0A0A0A',
  },
  memberBubblePending: {
    opacity: 0.45,
    borderColor: '#555555',
    borderStyle: 'dashed',
  },
  memberOverflow: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: '#2A2A2A',
    alignItems: 'center', justifyContent: 'center',
    borderColor: '#0A0A0A',
  },
  memberOverflowText: { fontSize: 11, fontWeight: '700', color: '#888888' },
  memberCountLabel: { fontSize: 14, color: '#888888', marginLeft: 18 },
  inviteNudge: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 14, borderWidth: 1, padding: 14,
  },
  inviteNudgeTextWrap: { flex: 1, gap: 2 },
  inviteNudgeTitle: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  inviteNudgeSub: { fontSize: 12, color: '#AAAAAA', lineHeight: 16 },
  inviteNudgeBtn: { borderRadius: 10, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  inviteNudgeBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  inviteNudgeClose: { padding: 2 },
  // Members bottom sheet
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheetContainer: { backgroundColor: '#1A1A1A', borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  // paddingTop matters more than it looks: it's what makes the sheet's real
  // touchable/draggable area (the Animated.View that owns the swipe-to-close
  // PanResponder) start meaningfully above the tiny 4px handle pill. Without
  // it, a touch aimed at "the top of the sheet" easily lands a few px high on
  // the backdrop TouchableOpacity instead — a sibling, not an ancestor, of the
  // sheet, so the swipe gesture is never even asked and nothing happens.
  sheetCard: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 24, maxHeight: 480 },
  sheetHandle: { width: 36, height: 4, backgroundColor: '#3A3A3A', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 4 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  sheetMemberRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 12, gap: 12,
    borderBottomWidth: 1, borderBottomColor: '#2A2A2A',
  },
  sheetAvatarPending: { opacity: 0.45 },
  // Kept for use in sheet
  memberInfo: { flex: 1 },
  memberName: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  pendingLabel: { fontSize: 11, color: '#888888', marginTop: 2 },
  roleBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#2A2A2A', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  roleText: { fontSize: 12, color: '#888888' },
  photoGrid: { flexDirection: 'row', gap: 2 },
  photoThumb: { flex: 1, aspectRatio: 1, overflow: 'hidden', backgroundColor: '#1A1A1A' },
  playOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  moreOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' },
  moreText: { color: '#fff', fontSize: 24, fontWeight: '800' },
  viewAllBtn: { alignSelf: 'flex-end', paddingTop: 6, paddingBottom: 2, paddingHorizontal: 2 },
  viewAllText: { color: '#FF6B35', fontSize: 13, fontWeight: '600' },
  emptyPhotos: {
    backgroundColor: '#1A1A1A', borderRadius: 16,
    padding: 32, alignItems: 'center', gap: 8,
    borderWidth: 1, borderColor: '#2A2A2A',
  },
  emptyPhotosText: { fontSize: 15, color: '#888888' },
  lockedBox: {
    backgroundColor: '#1A1A1A', borderRadius: 16, padding: 32,
    alignItems: 'center', gap: 8, borderWidth: 1, borderColor: '#2A2A2A',
  },
  lockedText: { fontSize: 15, color: '#888888', textAlign: 'center' },
  lockedHint: { fontSize: 12, color: '#888888', textAlign: 'center', paddingHorizontal: 12 },
  lockedCount: { fontSize: 13, color: '#FF6B35', fontWeight: '600' },
  startsBox: {
    alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 32, paddingHorizontal: 24,
  },
  startsText: { fontSize: 15, color: '#888888', textAlign: 'center', fontWeight: '600' },
  startsHint: { fontSize: 13, color: '#888888', textAlign: 'center' },
  liveActivityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#1A1A1A',
    borderWidth: 1,
    borderColor: '#2A2A2A',
    borderRadius: 16,
    padding: 16,
    marginTop: 16,
  },
  liveActivityTextWrap: { flex: 1, gap: 3 },
  liveActivityTitle: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  // #888888, not #555555 — this is content the user reads, so it must pass
  // WCAG AA on #0A0A0A (see the Design System note in CLAUDE.md).
  liveActivitySub: { fontSize: 13, color: '#888888', lineHeight: 18 },
  uploadArea: { gap: 10 },
  uploadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  uploadingCol: { gap: 10, alignSelf: 'stretch' },
  // Optimistic upload tiles — fixed size (not flex thirds) so a row of 1–2
  // pending items doesn't balloon.
  pendingGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pendingThumb: { width: 92, height: 92, borderRadius: 10, overflow: 'hidden', backgroundColor: '#1A1A1A' },
  pendingVideoBg: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#141414' },
  pendingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center', justifyContent: 'center',
  },
  failedOverlay: { backgroundColor: 'rgba(0,0,0,0.65)', borderWidth: 1, borderColor: '#FF3B30', borderRadius: 10 },
  failedRetry: { alignItems: 'center', gap: 2 },
  failedRetryText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  failedDismiss: {
    position: 'absolute', top: 4, right: 4,
    width: 20, height: 20, borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center', justifyContent: 'center',
  },
  lockedUploading: { color: '#888888', fontSize: 13, marginTop: 2 },
  uploadingText: { color: '#888888', fontSize: 15 },
  uploadError: { color: '#FF3B30', fontSize: 14 },
  pickerOptions: { gap: 10 },
  pickerBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    backgroundColor: '#1A1A1A', borderRadius: 14,
    paddingVertical: 16, borderWidth: 1, borderColor: '#2A2A2A',
  },
  pickerBtnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 16 },
  pickerCancelBtn: { paddingVertical: 12, alignItems: 'center' },
  pickerCancelText: { color: '#888888', fontSize: 15 },
  addPhotoBtn: {
    backgroundColor: '#FF6B35', borderRadius: 14,
    paddingVertical: 16, alignItems: 'center',
  },
  addPhotoBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
  errorText: { color: '#FF3B30', textAlign: 'center', marginTop: 40, fontSize: 15 },
  archiveSection: { gap: 10, marginTop: 16, paddingTop: 24, borderTopWidth: 1, borderTopColor: '#1A1A1A' },
  dangerZone: { gap: 10, marginTop: 16, paddingTop: 24, borderTopWidth: 1, borderTopColor: '#1A1A1A' },
  dangerLabel: { fontSize: 12, fontWeight: '600', color: '#888888', textTransform: 'uppercase', letterSpacing: 0.5 },
  archiveBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 14, paddingVertical: 16,
    backgroundColor: '#1A1A1A', borderWidth: 1, borderColor: '#2A2A2A',
  },
  archiveBtnText: { color: '#888888', fontSize: 16, fontWeight: '600' },
  deleteBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 14, paddingVertical: 16,
    backgroundColor: '#1A1A1A', borderWidth: 1, borderColor: '#3A1A1A',
  },
  deleteBtnText: { color: '#FF3B30', fontSize: 16, fontWeight: '600' },
  revealOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: '#000000CC', justifyContent: 'center', alignItems: 'center', gap: 12,
  },
  revealTitle: { fontSize: 32, fontWeight: '800', color: '#FFFFFF' },
  revealSub: { fontSize: 16, color: '#888888' },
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

const ms = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 24, paddingTop: 20, paddingBottom: 16,
  },
  title: { fontSize: 22, fontWeight: '800', color: '#FFFFFF' },
  done: { fontSize: 16, fontWeight: '600', color: '#FF6B35' },
  tabs: {
    flexDirection: 'row', gap: 8, marginHorizontal: 24, marginBottom: 12,
    backgroundColor: '#1A1A1A', borderRadius: 12, padding: 4,
  },
  tab: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  tabText: { color: '#888888', fontWeight: '700', fontSize: 14 },
  tabTextActive: { color: '#FFFFFF' },
  emptyTab: { color: '#888888', fontSize: 14, textAlign: 'center', paddingVertical: 24, paddingHorizontal: 16 },
  input: {
    marginHorizontal: 24, backgroundColor: '#1A1A1A', borderRadius: 12,
    paddingHorizontal: 16, paddingVertical: 14, fontSize: 16,
    color: '#FFFFFF', borderWidth: 1, borderColor: '#2A2A2A',
  },
  results: { marginTop: 8, marginHorizontal: 24, gap: 8 },
  row: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#1A1A1A', borderRadius: 12, padding: 12, gap: 12,
  },
  name: { flex: 1, fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  inviteBtn: {
    backgroundColor: '#FF6B35', borderRadius: 8,
    paddingHorizontal: 14, paddingVertical: 7,
  },
  inviteBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  error: { color: '#FF3B30', fontSize: 14, marginHorizontal: 24, marginTop: 8 },
  success: { color: '#30D158', fontSize: 14, marginHorizontal: 24, marginTop: 12, fontWeight: '600' },
  sep: { height: 1, backgroundColor: '#1A1A1A', marginHorizontal: 24, marginTop: 24, marginBottom: 20 },
  shareBtn: {
    marginHorizontal: 24, backgroundColor: '#1A1A1A', borderRadius: 14,
    paddingVertical: 16, alignItems: 'center', borderWidth: 1, borderColor: '#2A2A2A',
  },
  shareBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
  qrToggleBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 7, marginHorizontal: 24, marginTop: 12, paddingVertical: 12,
  },
  qrToggleBtnText: { color: '#888888', fontSize: 14, fontWeight: '500' },
  qrOverlay: {
    position: 'absolute', inset: 0, backgroundColor: '#0A0A0A',
    alignItems: 'center', justifyContent: 'center', gap: 12,
    borderTopLeftRadius: 10, borderTopRightRadius: 10,
  },
  qrCloseBtn: {
    position: 'absolute', top: 20, left: 20,
    width: 40, height: 40, alignItems: 'center', justifyContent: 'center',
  },
  qrHeading: { fontSize: 22, fontWeight: '700', color: '#FFFFFF' },
  qrSub: { fontSize: 15, color: '#888888', marginBottom: 8 },
  qrBox: { backgroundColor: '#1A1A1A', borderRadius: 20, padding: 20, borderWidth: 1, borderColor: '#2A2A2A' },
  qrMsg: { fontSize: 13, color: '#30D158', fontWeight: '500' },
  qrActions: { flexDirection: 'row', gap: 12, marginTop: 8 },
  qrActionBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    backgroundColor: '#1A1A1A', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 18,
    borderWidth: 1, borderColor: '#2A2A2A',
  },
  qrActionText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
});

const gal = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 8,
  },
  title: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', flex: 1 },
  count: { fontSize: 15, color: '#888888', fontWeight: '600' },
  closeBtn: { padding: 8 },
  closeText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  thumb: { overflow: 'hidden', backgroundColor: '#1A1A1A' },
  playOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
});
