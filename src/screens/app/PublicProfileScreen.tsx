import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleProp, StyleSheet, Text, useWindowDimensions, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { AppStackParamList } from '../../types/navigation';
import { useTheme } from '../../context/ThemeContext';
import SkeletonBox, { SkeletonCircle } from '../../components/Skeleton';
import RetryPrompt from '../../components/RetryPrompt';
import ReportModal from '../../components/ReportModal';
import ConfirmModal from '../../components/ConfirmModal';
import ProBadge from '../../components/ProBadge';
import PressableScale from '../../components/PressableScale';
import { capsuleMorph, type MorphOrigin } from '../../components/CapsuleMorph';
import CircleButton from '../../components/profile/CircleButton';
import PersonAvatar from '../../components/profile/PersonAvatar';
import InlineError from '../../components/profile/InlineError';
import CapsuleCoverCard, { TILE_HEIGHT } from '../../components/profile/CapsuleCoverCard';
import InviteToCapsuleSheet from '../../components/profile/InviteToCapsuleSheet';
import PublicProfileMenu from '../../components/profile/PublicProfileMenu';
import { Check, ChevronLeft, Close, More } from '../../components/capsule/CapsuleIcons';
import { Ban, Clock } from '../../components/PeopleIcons';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { useBlockedUsers } from '../../hooks/useBlockedUsers';
import { useCapsuleCovers } from '../../hooks/useCapsuleCovers';
import { blockStore } from '../../lib/blocks';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { haptics } from '../../lib/haptics';
import { reportError } from '../../lib/sentry';
import { capsuleOrder, firstName, togetherCount, type CapsuleTiming } from '../../lib/publicProfile';
import {
  getFriendStatus, sendFriendRequest, acceptFriendRequest, removeFriendship,
  type FriendStatus,
} from '../../lib/friends';

type Props = NativeStackScreenProps<AppStackParamList, 'PublicProfile'>;

type Profile = { id: string; display_name: string; bio: string | null; avatar_url: string | null; subscription_tier?: string };
type SharedCapsule = CapsuleTiming & { title: string; owner_id: string; cover_key: string | null };

type Action = 'add' | 'cancel' | 'accept' | 'decline' | 'unfriend' | 'unblock';

/** What each action shows while it saves, and what it says when it doesn't. */
const ACTIONS: Record<Exclude<Action, 'unblock'>, { next: FriendStatus; run: typeof removeFriendship; failed: string }> = {
  add: { next: 'outgoing', run: sendFriendRequest, failed: 'Couldn’t send your request.' },
  cancel: { next: 'none', run: removeFriendship, failed: 'Couldn’t cancel your request.' },
  accept: { next: 'friends', run: acceptFriendRequest, failed: 'Couldn’t accept the request.' },
  decline: { next: 'none', run: removeFriendship, failed: 'Couldn’t decline the request.' },
  unfriend: { next: 'none', run: removeFriendship, failed: 'Couldn’t unfriend them.' },
};

export default function PublicProfileScreen({ route, navigation }: Props) {
  const { accentColor, onAccentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { userId } = route.params;
  const isOwnProfile = userId === sessionStore.get()?.user.id;

  const [profile, setProfile] = useState<Profile | null>(null);
  const [shared, setShared] = useState<SharedCapsule[]>([]);
  const [sharedFailed, setSharedFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  /** Null until known. */
  const [friendStatus, setFriendStatus] = useState<FriendStatus | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failedAction, setFailedAction] = useState<Action | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const busyRef = useRef(false);
  const blockingRef = useRef(false);
  const mounted = useRef(true);
  const isBlocked = useBlockedUsers().has(userId);
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(loading);
  const covers = useCapsuleCovers(shared);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    setFriendStatus(null);
    setFailedAction(null);
    loadStatus();
    setLoading(true);
    load();
  }, [userId]);

  async function loadStatus() {
    setStatusFailed(false);
    try {
      setFriendStatus(await getFriendStatus(userId));
    } catch (e) {
      reportError(e, { where: 'PublicProfileScreen.friendStatus' });
      setStatusFailed(true);
    }
  }

  function fetchShared() {
    // Mutual capsules in ONE query: the capsule_members SELECT policy is
    // `capsule_id IN get_my_capsule_ids()`, so filtering to the OTHER user's rows is
    // already restricted by RLS to capsules I also belong to — the intersection is
    // computed server-side. No separate "my memberships" fetch or `.in(ids)` list.
    return supabase
      .from('capsule_members')
      .select('capsule_id, capsules(id, owner_id, title, status, cover_key, unlock_at, unlock_mode, unlocked_at)')
      .eq('user_id', userId)
      .not('joined_at', 'is', null);
  }

  function applyShared({ data, error }: { data: any[] | null; error: unknown }) {
    if (error) reportError(error, { where: 'PublicProfileScreen.shared' });
    setSharedFailed(!!error);
    setShared(capsuleOrder((data ?? []).flatMap(r => r.capsules ?? []) as SharedCapsule[], Date.now()));
  }

  async function load() {
    const [profileRes, sharedRes] = await Promise.all([
      supabase.from('users').select('id, display_name, bio, avatar_url, subscription_tier').eq('id', userId).single(),
      fetchShared(),
    ]);
    if (profileRes.error) reportError(profileRes.error, { where: 'PublicProfileScreen.profile' });
    setProfile((profileRes.data as Profile | null) ?? null);
    applyShared(sharedRes);
    setLoading(false);
  }

  async function act(action: Action) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFailedAction(null);
    let error: string | undefined;
    if (action === 'unblock') {
      ({ error } = await blockStore.unblock(userId));
    } else {
      const before = friendStatus;
      setFriendStatus(ACTIONS[action].next); // optimistic
      ({ error } = await ACTIONS[action].run(userId));
      if (error) setFriendStatus(before);
      // My profile's friend count changed.
      else if (action === 'accept' || action === 'unfriend') cache.invalidate('profile');
    }
    if (error) {
      haptics.error();
      setFailedAction(action);
    }
    busyRef.current = false;
    setBusy(false);
  }

  async function confirmBlock() {
    if (blockingRef.current) return;
    blockingRef.current = true;
    setBlocking(true);
    const { error } = await blockStore.block(userId);
    blockingRef.current = false;
    if (error) toast.error('Couldn’t block them — try again.');
    if (!mounted.current) return;
    setBlocking(false);
    setShowBlockConfirm(false);
  }

  const bar = (menu?: boolean) => (
    <View style={[styles.bar, { marginTop: insets.top }]}>
      <CircleButton label="Back" onPress={() => navigation.goBack()}>
        <ChevronLeft size={20} color="#FFFFFF" />
      </CircleButton>
      {menu && (
        <CircleButton label="More options" onPress={() => setMenuOpen(true)}>
          <More size={20} color="#FFFFFF" />
        </CircleButton>
      )}
    </View>
  );

  const tileWidth = (width - 32 - 8) / 2;

  if (loading) {
    return (
      <View style={styles.container}>
        {bar()}
        {timedOut ? (
          <RetryPrompt onRetry={() => { resetTimeout(); loadStatus(); load(); }} />
        ) : (
          <View style={styles.body}>
            <View style={styles.header}>
              <SkeletonCircle size={72} />
              <View style={styles.identity}>
                <SkeletonBox width={160} height={22} borderRadius={8} />
                <SkeletonBox width={200} height={14} borderRadius={6} />
              </View>
            </View>
            {!isOwnProfile && <View style={styles.buttons}><ButtonsSkeleton /></View>}
            <View style={[styles.grid, styles.skeletonGrid]}>
              <SkeletonBox width={tileWidth} height={TILE_HEIGHT} borderRadius={20} />
              <SkeletonBox width={tileWidth} height={TILE_HEIGHT} borderRadius={20} />
            </View>
          </View>
        )}
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={styles.container}>
        {bar()}
        <RetryPrompt message="Couldn’t load this profile." onRetry={() => { setLoading(true); loadStatus(); load(); }} />
      </View>
    );
  }

  const name = profile.display_name;
  const friends = friendStatus === 'friends';
  const now = Date.now();
  const invite = (dark: boolean, style?: StyleProp<ViewStyle>) => (
    <Button
      label="Invite to capsule"
      color={dark ? '#FFFFFF' : '#0A0A0A'}
      style={[dark ? styles.dark : styles.white, style]}
      onPress={() => setShowInvite(true)}
    />
  );

  let buttons: React.ReactNode = null;
  if (isBlocked) {
    buttons = (
      <View style={styles.stack}>
        <View style={styles.notice}>
          <Ban size={22} color="#888888" />
          <Text style={styles.noticeText}>You blocked this user. You won’t see their photos or reactions.</Text>
        </View>
        <Button label="Unblock" style={styles.dark} onPress={() => act('unblock')} disabled={busy} />
      </View>
    );
  } else if (statusFailed) {
    // Not knowing is not the same as not being friends: offer only the invite.
    buttons = (
      <View style={styles.stack}>
        {invite(true)}
        <InlineError message="Couldn’t load your friendship." onRetry={loadStatus} />
      </View>
    );
  } else if (friendStatus === null) {
    buttons = <ButtonsSkeleton />;
  } else if (friendStatus === 'incoming') {
    buttons = (
      <View style={styles.stack}>
        <View style={styles.request}>
          <View style={styles.requestText}>
            <Text style={styles.requestTitle} maxFontSizeMultiplier={1.3}>Wants to be friends</Text>
            <Text style={styles.requestSub} maxFontSizeMultiplier={1.3}>Accept or decline</Text>
          </View>
          <PressableScale
            style={[styles.accept, { backgroundColor: accentColor }]}
            onPress={() => act('accept')}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Accept friend request"
          >
            <Text style={[styles.label, { color: onAccentColor }]} maxFontSizeMultiplier={1.3}>Accept</Text>
          </PressableScale>
          <CircleButton label="Decline friend request" color="#242424" onPress={() => act('decline')} disabled={busy}>
            <Close size={20} color="#FFFFFF" />
          </CircleButton>
        </View>
        {invite(true)}
      </View>
    );
  } else if (friends) {
    buttons = (
      <View style={styles.pair}>
        <View style={styles.status} accessible accessibilityLabel="Friends">
          <Check size={20} color="#30D158" />
          <Text style={styles.statusText} numberOfLines={1} maxFontSizeMultiplier={1.3}>Friends</Text>
        </View>
        {invite(false, styles.fill)}
      </View>
    );
  } else {
    buttons = (
      <View style={styles.pair}>
        {friendStatus === 'none' ? (
          <Button
            label="Add friend"
            color={onAccentColor}
            style={[styles.fill, { backgroundColor: accentColor }]}
            onPress={() => act('add')}
            disabled={busy}
          />
        ) : (
          <Button
            label="Requested"
            accessibilityLabel="Cancel friend request"
            icon={<Clock size={20} color="#888888" />}
            labelStyle={styles.statusText}
            style={[styles.fill, styles.requested]}
            onPress={() => act('cancel')}
            disabled={busy}
          />
        )}
        {invite(true, styles.fill)}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {bar(!isOwnProfile)}
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.header}>
          <PersonAvatar id={userId} name={name} url={profile.avatar_url} size={72} fontSize={29} />
          <View style={styles.identity}>
            <View style={styles.nameRow}>
              <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.3} accessibilityRole="header">{name}</Text>
              {profile.subscription_tier === 'pro' && <ProBadge plain />}
            </View>
            {profile.bio ? <Text style={styles.bio} numberOfLines={3}>{profile.bio}</Text> : null}
          </View>
        </View>

        {!isOwnProfile && <View style={styles.buttons}>{buttons}</View>}
        {!isOwnProfile && failedAction && (
          <InlineError
            style={styles.actionError}
            message={failedAction === 'unblock' ? 'Couldn’t unblock them.' : ACTIONS[failedAction].failed}
            onRetry={() => act(failedAction)}
          />
        )}

        {sharedFailed ? (
          <InlineError
            style={styles.sharedError}
            message="Couldn’t load your capsules together."
            onRetry={() => { fetchShared().then(applyShared); }}
          />
        ) : shared.length > 0 ? (
          <>
            <View style={styles.heading}>
              <Text style={styles.headingText} accessibilityRole="header">{friends ? 'You two' : 'Capsules together'}</Text>
              {friends && <Text style={styles.count}>{togetherCount(shared.length)}</Text>}
            </View>
            <View style={styles.grid}>
              {shared.map(c => (
                <CapsuleCoverCard
                  key={c.id}
                  capsule={c}
                  cover={covers[c.id]}
                  width={tileWidth}
                  now={now}
                  onPress={(capsuleId: string, origin: MorphOrigin) =>
                    capsuleMorph.open(capsuleId, origin, fromCard => navigation.navigate('CapsuleDetail', { capsuleId, fromCard }))}
                />
              ))}
            </View>
          </>
        ) : !isOwnProfile ? (
          <View style={styles.empty}>
            <Text style={styles.headingText}>No capsules together yet</Text>
            <Text style={styles.emptyText}>Capsules you’re both in will show here.</Text>
          </View>
        ) : null}
      </ScrollView>

      <PublicProfileMenu
        visible={menuOpen}
        name={name}
        isFriend={friends}
        isBlocked={isBlocked}
        onClose={() => setMenuOpen(false)}
        onUnfriend={() => act('unfriend')}
        onReport={() => setShowReport(true)}
        onBlock={() => setShowBlockConfirm(true)}
        onUnblock={() => act('unblock')}
      />
      <InviteToCapsuleSheet
        visible={showInvite}
        userId={userId}
        name={firstName(name)}
        onClose={() => setShowInvite(false)}
      />
      <ReportModal
        visible={showReport}
        targetType="user"
        targetId={userId}
        onClose={() => setShowReport(false)}
      />
      <ConfirmModal
        visible={showBlockConfirm}
        title="Block this user?"
        message="They won't be able to appear in your invites, and you won't see their photos or reactions. They won't be notified."
        confirmLabel="Block"
        destructive
        loading={blocking}
        onConfirm={confirmBlock}
        onCancel={() => setShowBlockConfirm(false)}
      />
    </View>
  );
}

function Button({ label, accessibilityLabel = label, icon, color = '#FFFFFF', labelStyle, style, onPress, disabled }: {
  label: string;
  accessibilityLabel?: string;
  icon?: React.ReactNode;
  color?: string;
  labelStyle?: object;
  style: StyleProp<ViewStyle>;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <PressableScale
      style={[styles.button, style]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {icon}
      <Text
        style={[styles.label, { color }, labelStyle]}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.3}
      >
        {label}
      </Text>
    </PressableScale>
  );
}

function ButtonsSkeleton() {
  return (
    <View style={styles.pair}>
      <SkeletonBox height={52} borderRadius={16} style={styles.fill} />
      <SkeletonBox height={52} borderRadius={16} style={styles.fill} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  bar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16 },
  body: { paddingTop: 12, paddingHorizontal: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  identity: { flex: 1, minWidth: 0, gap: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flexShrink: 1, fontSize: 24, fontWeight: '800', letterSpacing: -0.36, color: '#FFFFFF' },
  bio: { fontSize: 14, fontWeight: '500', color: '#888888' },

  buttons: { marginTop: 18 },
  stack: { gap: 12 },
  pair: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
  button: {
    height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 16, paddingHorizontal: 12,
  },
  label: { flexShrink: 1, fontSize: 17, fontWeight: '700' },
  white: { backgroundColor: '#FFFFFF', borderRadius: 26 },
  dark: { backgroundColor: '#1A1A1A', borderWidth: 1, borderColor: '#2A2A2A' },
  requested: { backgroundColor: '#1A1A1A' },
  status: {
    width: 130, height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: '#1A1A1A', borderRadius: 16,
  },
  statusText: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  request: {
    flexDirection: 'row', alignItems: 'center', minHeight: 68, padding: 12, gap: 10,
    backgroundColor: '#1A1A1A', borderRadius: 16,
  },
  requestText: { flex: 1, gap: 2 },
  requestTitle: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  requestSub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  accept: { height: 44, paddingHorizontal: 18, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  notice: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#1A1A1A', borderRadius: 16, padding: 16,
  },
  noticeText: { flex: 1, fontSize: 14, fontWeight: '500', lineHeight: 20, color: '#FFFFFF' },
  actionError: { marginTop: 12 },

  // The text sits at the bottom of the 34pt row.
  heading: {
    marginTop: 12, marginBottom: 12, minHeight: 34,
    flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12,
  },
  headingText: { flexShrink: 1, fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  count: { fontSize: 13, fontWeight: '500', color: '#888888' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  skeletonGrid: { marginTop: 24 },
  sharedError: { marginTop: 20 },
  empty: { marginTop: 32, gap: 6 },
  emptyText: { fontSize: 14, fontWeight: '500', color: '#888888' },
});
