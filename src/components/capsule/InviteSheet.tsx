import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, ScrollView, Share, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as MediaLibrary from 'expo-media-library';
import QRCode from 'react-native-qrcode-svg';
import ViewShot from 'react-native-view-shot';
import { PLACEHOLDER_COLOR, useTheme } from '../../context/ThemeContext';
import { supabase } from '../../lib/supabase';
import { blockStore } from '../../lib/blocks';
import { isDemoAccountId } from '../../lib/demoAccounts';
import { listFriends, type FriendProfile } from '../../lib/friends';
import { usePeopleSearch } from '../../hooks/usePeopleSearch';
import { capsuleCap, GROUP_FULL_MESSAGE } from '../../lib/tierLimits';
import { proGateHit } from '../../lib/proGate';
import { toast } from '../../lib/toast';
import { reportError } from '../../lib/sentry';
import { takenSpots } from '../../lib/capsulePeople';
import { inviteText, joinUrl } from '../../lib/inviteText';
import { hitSlopFor, MAX_FONT_SCALE } from '../../lib/uiTokens';
import MainButton from '../MainButton';
import { Avatar } from './AwardsParts';
import { CapsuleWordmark } from '../brand/Logo';
import PressableScale from '../PressableScale';
import Sheet, { SheetClose } from './Sheet';
import { SheetDivider } from './SheetRow';
import { useAfterClose } from './SheetAfterClose';
import { ChevronLeft, Download, Qr, Share as ShareIcon } from './CapsuleIcons';

const TAB_SLOP = { top: 4, bottom: 4 };

type Props = {
  visible: boolean;
  onClose: () => void;
  capsuleId: string;
  title: string;
  isOwner: boolean;
  /** Everyone already in, joined or invited. */
  existingMemberIds: string[];
  ownerTier: string;
  /** From unsyncedPlan(): the owner may have Pro the server doesn't count yet. */
  plan?: 'syncing' | 'checking' | null;
  /** A group's scheduled capsule follows the group's limit. */
  fromSchedule?: boolean;
  group?: { member_limit: number | null; photo_limit: number | null } | null;
  onInvited: () => void;
  /** Open straight on the QR code. */
  initialQR?: boolean;
  /** The capsule has opened: the invite asks to see it, not to add to it. */
  opened?: boolean;
};

/** The system share sheet with the capsule's invite. */
export async function shareInviteLink(capsuleId: string, title: string, opened = false) {
  try {
    await Share.share({ message: inviteText(title, capsuleId, opened) });
  } catch (err) {
    reportError(err, { where: 'shareInviteLink' });
    toast.error("Couldn't open sharing. Try again.");
  }
}

/**
 * Link and QR for every joined member; finding and inviting people is the
 * owner's only.
 */
export default function InviteSheet(props: Props) {
  const { visible, onClose, title, initialQR = false } = props;
  const [showQR, setShowQR] = useState(initialQR);
  const { closeThen, flush } = useAfterClose(onClose);
  // Kept here, not in Body: reopening shows them at once, and the Sheet can glide
  // to its new height when they arrive. Null: not known yet.
  const [friends, setFriends] = useState<FriendProfile[] | null>(null);
  useEffect(() => {
    if (!visible) return;
    setShowQR(initialQR);
    if (!props.isOwner) return;
    listFriends()
      .then(setFriends)
      .catch(err => { setFriends(f => f ?? []); reportError(err, { where: 'InviteSheet.listFriends' }); });
  }, [visible]);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onClosed={flush}
      title="Add people"
      subtitle={title}
      header={showQR ? (
        <View style={styles.qrHeader}>
          {initialQR ? <View style={styles.back} /> : (
            <PressableScale style={styles.back} onPress={() => setShowQR(false)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
              <ChevronLeft size={20} />
            </PressableScale>
          )}
          <Text style={styles.qrHeading} accessibilityRole="header" maxFontSizeMultiplier={1.3}>Scan to join</Text>
          <SheetClose onPress={onClose} />
        </View>
      ) : undefined}
    >
      <Body {...props} allFriends={friends} showQR={showQR} onShowQR={() => { Keyboard.dismiss(); setShowQR(true); }} closeThen={closeThen} />
    </Sheet>
  );
}

// Mounted by the Sheet only while it's up, so every opening starts clean.
function Body({
  capsuleId, title, isOwner, existingMemberIds, ownerTier, plan, fromSchedule, group, onInvited, opened, allFriends, showQR, onShowQR, closeThen,
}: Props & { allFriends: FriendProfile[] | null; showQR: boolean; onShowQR: () => void; closeThen: (run: () => void) => void }) {
  const { accentColor, onAccentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // Smaller on a short screen, so the wordmark and buttons still fit.
  const qrSize = Math.min(210, Math.round(height * 0.28));
  const [tab, setTab] = useState<'friends' | 'search'>('friends');
  const friends = (allFriends ?? []).filter(f => !existingMemberIds.includes(f.id) && !blockStore.has(f.id) && !isDemoAccountId(f.id));
  const { search, setSearch, status, users } = usePeopleSearch();
  const [inviting, setInviting] = useState<string | null>(null);
  const [invitedIds, setInvitedIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [qrMessage, setQrMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [keyboard, setKeyboard] = useState(0);
  const inviteTimestamps = useRef<number[]>([]);
  const viewShotRef = useRef<any>(null);

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', e => setKeyboard(e.endCoordinates?.height ?? 0));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(0));
    return () => { show.remove(); hide.remove(); };
  }, []);

  async function invite(userId: string) {
    // The member cap keys off the capsule OWNER's tier.
    const limit = capsuleCap(
      { from_schedule: fromSchedule, group, owner: { subscription_tier: ownerTier } }, 'membersPerCapsule',
    );
    if (limit && takenSpots(existingMemberIds, invitedIds) >= limit.cap) {
      // Said on the sheet's own toast: no upgrade to offer.
      if (limit.fromGroup || ownerTier === 'pro') { toast.error(GROUP_FULL_MESSAGE); return; }
      // The limit sheet is its own Modal: this one has to leave first.
      Keyboard.dismiss();
      closeThen(() => proGateHit({
        currentUserIsHost: isOwner,
        guestMessage: 'This capsule is full. Its host is on the free plan.',
        title: 'This capsule is full',
        ownerMessage: 'Capsule Pro raises the limit to 50 people.',
        plan,
      }));
      return;
    }
    const now = Date.now();
    inviteTimestamps.current = inviteTimestamps.current.filter(t => now - t < 60_000);
    if (inviteTimestamps.current.length >= 10) {
      setError('Too many invites. Wait a moment before sending more.');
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
      setError(err.message?.includes('MEMBER_LIMIT_REACHED')
        ? GROUP_FULL_MESSAGE
        : "Couldn't send the invite. They may already be in this capsule.");
    } else {
      setInvitedIds(prev => [...prev, userId]);
      onInvited();
      // Best effort: the in-app notification comes from a DB trigger anyway.
      supabase.functions.invoke('send-invite-push', { body: { capsuleId, inviteeId: userId } }).catch(() => {});
    }
    setInviting(null);
  }

  const shareLink = () => shareInviteLink(capsuleId, title, opened);

  async function saveQR() {
    // Said inline too: a toast sits behind this Modal.
    const fail = (text: string) => { setQrMessage({ text, failed: true }); toast.error(text); };
    setQrMessage(null);
    try {
      // writeOnly: we only ever add to the library.
      const { status } = await MediaLibrary.requestPermissionsAsync(true);
      if (status !== 'granted') { fail('Enable Photos access in Settings to save the QR code.'); return; }
      const uri = await viewShotRef.current?.capture?.();
      if (!uri) return;
      await MediaLibrary.saveToLibraryAsync(uri);
      setQrMessage({ text: 'QR code saved to camera roll', failed: false });
      toast.show('QR code saved to camera roll');
    } catch {
      fail("Couldn't save the QR code. Try again.");
    }
  }

  const pill = (label: string, Icon: typeof Qr, onPress: () => void, primary: boolean) => (
    <MainButton
      label={label}
      tone={primary ? 'primary' : 'secondary'}
      icon={<Icon size={20} color={primary ? '#0A0A0A' : '#FFFFFF'} />}
      onPress={onPress}
      style={styles.pill}
    />
  );

  if (showQR) {
    return (
      <>
        <View style={styles.qrWrap}>
          <Text style={styles.qrTitle} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>{title}</Text>
          <ViewShot ref={viewShotRef} options={{ format: 'png', quality: 1 }}>
            <View style={styles.qrBox} accessible accessibilityLabel="QR code to join this capsule">
              <QRCode value={joinUrl(capsuleId)} size={qrSize} color="#FFFFFF" backgroundColor="#1A1A1A" />
              {/* The gap keeps it clear of the code's quiet zone. */}
              <CapsuleWordmark width={96} style={styles.qrMark} />
            </View>
          </ViewShot>
          {qrMessage ? <Text style={[styles.message, qrMessage.failed ? styles.failed : styles.ok]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{qrMessage.text}</Text> : null}
        </View>
        <View style={styles.actions}>
          {pill('Share link', ShareIcon, shareLink, true)}
          {Platform.OS !== 'web' && pill('Save QR', Download, saveQR, false)}
        </View>
      </>
    );
  }

  const results = users.filter(u => !existingMemberIds.includes(u.id) && !invitedIds.includes(u.id) && !blockStore.has(u.id));
  const people = tab === 'search' ? results : friends.filter(f => !invitedIds.includes(f.id));
  const empty = tab === 'search'
    ? (status === 'failed' ? 'Couldn’t search. Check your connection and try again.'
      : status !== 'done' ? null
      : users.length > 0 ? 'Everyone matching is already in this capsule.'
      : 'No one found with that name.')
    : !allFriends ? ' ' // holds the line's place
    : friends.length === 0 ? 'No friends to add yet. Add friends from their profile.'
    : 'All your friends are already in this capsule.';

  return (
    <>
      {isOwner && (
        <>
          <View style={styles.tabs}>
            {(['friends', 'search'] as const).map(t => (
              <PressableScale
                key={t}
                style={[styles.tab, tab === t && { backgroundColor: accentColor }]}
                onPress={() => setTab(t)}
                accessibilityRole="button"
                hitSlop={TAB_SLOP}
                accessibilityState={{ selected: tab === t }}
                accessibilityLabel={t === 'friends' ? 'Friends' : 'Search'}
              >
                <Text style={[styles.tabText, tab === t && { color: onAccentColor }]} maxFontSizeMultiplier={1.3}>
                  {t === 'friends' ? 'Friends' : 'Search'}
                </Text>
              </PressableScale>
            ))}
          </View>
          {tab === 'search' && (
            <TextInput
              style={styles.input}
              placeholder="Search by name"
              placeholderTextColor={PLACEHOLDER_COLOR}
              value={search}
              onChangeText={setSearch}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            />
          )}
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {people.length === 0 && empty ? <Text style={styles.empty} maxFontSizeMultiplier={MAX_FONT_SCALE}>{empty}</Text> : null}
            {people.map((u, i) => (
              <React.Fragment key={u.id}>
                {i > 0 && <SheetDivider />}
                <View style={styles.row}>
                  <Avatar member={{ id: u.id, name: u.display_name ?? 'Someone', avatarUrl: u.avatar_url }} size={44} fontSize={18} />
                  <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.3}>{u.display_name ?? 'Someone'}</Text>
                  <PressableScale
                    style={styles.invite}
                    onPress={() => invite(u.id)}
                    disabled={!!inviting}
                    hitSlop={hitSlopFor(64, 36)}
                    accessibilityRole="button"
                    accessibilityLabel={`Invite ${u.display_name ?? 'Someone'}`}
                  >
                    <Text style={styles.inviteText} maxFontSizeMultiplier={1.3}>
                      {inviting === u.id ? '…' : 'Invite'}
                    </Text>
                  </PressableScale>
                </View>
              </React.Fragment>
            ))}
          </ScrollView>
          {error ? <Text style={[styles.message, styles.failed]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{error}</Text> : null}
          {invitedIds.length > 0 && (
            <Text style={[styles.message, styles.ok]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{invitedIds.length} invite{invitedIds.length > 1 ? 's' : ''} sent</Text>
          )}
        </>
      )}
      {keyboard > 0 ? (
        // Lifts the sheet's content above the keyboard.
        <View style={{ height: Math.max(0, keyboard - Math.max(insets.bottom + 8, 24)) }} />
      ) : (
        <View style={styles.actions}>
          {pill('Share link', ShareIcon, shareLink, true)}
          {pill('Show QR', Qr, onShowQR, false)}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  qrHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  back: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' },
  qrHeading: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  qrWrap: { alignItems: 'center', gap: 12 },
  qrTitle: { fontSize: 15, fontWeight: '500', color: '#888888', textAlign: 'center' },
  qrBox: { backgroundColor: '#1A1A1A', borderRadius: 16, padding: 20, borderWidth: 1, borderColor: '#2A2A2A' },
  qrMark: { alignSelf: 'center', marginTop: 24 },
  tabs: { flexDirection: 'row', gap: 4, backgroundColor: '#0A0A0A', borderRadius: 12, padding: 4 },
  tab: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  tabText: { color: '#888888', fontWeight: '700', fontSize: 14 },
  input: {
    backgroundColor: '#0A0A0A', borderRadius: 12, borderWidth: 1, borderColor: '#2A2A2A',
    paddingHorizontal: 16, paddingVertical: 14, fontSize: 16, color: '#FFFFFF',
  },
  list: { flexGrow: 0, flexShrink: 1 },
  empty: { color: '#888888', fontSize: 14, textAlign: 'center', paddingVertical: 24, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  name: { flex: 1, fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  invite: { minWidth: 64, minHeight: 36, borderRadius: 18, paddingHorizontal: 16, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  inviteText: { fontWeight: '700', fontSize: 14, color: '#0A0A0A' },
  message: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  failed: { color: '#FF3B30' },
  ok: { color: '#30D158' },
  actions: { flexDirection: 'row', gap: 10 },
  pill: { flex: 1 },
});
