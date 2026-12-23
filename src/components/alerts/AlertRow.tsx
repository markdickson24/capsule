import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '../../context/ThemeContext';
import type { SignedCover } from '../../lib/capsuleCover';
import { transformAvatarUrl } from '../../lib/avatarUrl';
import { unlockReminderText } from '../../lib/notificationGrouping';
import { subLine, votingClosingText, type DisplayNotification } from '../../lib/alertsList';
import CapsuleCover from '../CapsuleCover';
import { LockOpen, Clock, Heart, Calendar } from '../PeopleIcons';
import { Lock, Users, Camera, ImageIcon, Trophy, Sparkle, Check, PlusIcon } from '../capsule/CapsuleIcons';
import { MailIcon } from '../OutlineIcons';

/** A capsule's (or group's) picture: the cover photo, else its gradient and a glyph. */
export function CapsulePicture({ id, cover, Glyph, size = 48, radius = 12 }: {
  id: string;
  cover?: SignedCover;
  Glyph?: typeof Lock;
  size?: number;
  radius?: number;
}) {
  return (
    <CapsuleCover capsuleId={id} cover={cover} palette="hero" style={{ width: size, height: size, borderRadius: radius }}>
      {!cover && Glyph ? <Glyph size={20} color="#FFFFFF" /> : null}
    </CapsuleCover>
  );
}

export function PersonPicture({ name, url }: { name: string; url: string | null | undefined }) {
  const source = transformAvatarUrl(url, 48);
  if (source) return <Image source={source} style={styles.person} contentFit="cover" transition={200} />;
  return (
    <View style={[styles.picture, styles.person]}>
      <Text style={styles.initial} maxFontSizeMultiplier={1.3}>{(name[0] ?? '?').toUpperCase()}</Text>
    </View>
  );
}

function badgeFor(type: DisplayNotification['type'], accent: string) {
  switch (type) {
    case 'unlock': return { Icon: LockOpen, color: '#30D158' };
    case 'unlock_reminder': return { Icon: Clock, color: '#2A2A2A' };
    case 'superlative_closing_soon': return { Icon: Clock, color: accent };
    case 'superlative_won': return { Icon: Trophy, color: accent };
    case 'superlative_suggested': return { Icon: Sparkle, color: '#2A2A2A' };
    case 'reaction': return { Icon: Heart, color: accent };
    case 'contribution_activity': return { Icon: ImageIcon, color: '#2A2A2A' };
    case 'contribution_nudge': return { Icon: Camera, color: accent };
    case 'capsule_started': return { Icon: Camera, color: '#2A2A2A' };
    case 'friend_accept': return { Icon: Check, color: '#30D158' };
    case 'group_capsule': return { Icon: PlusIcon, color: '#2A2A2A' };
    case 'group_capsule_upcoming': return { Icon: Calendar, color: '#2A2A2A' };
    default: return { Icon: MailIcon, color: '#2A2A2A' };
  }
}

function Name({ children }: { children: React.ReactNode }) {
  return <Text style={styles.name}>{children}</Text>;
}

function sentence(item: DisplayNotification, now: number) {
  const capsule = (fallback: string) => <Name>{item.capsules?.title ?? fallback}</Name>;
  const actor = <Name>{item.actor?.display_name ?? 'Someone'}</Name>;
  const photos = `${item.count ?? 0} ${item.count === 1 ? 'photo' : 'photos'}`;

  switch (item.type) {
    case 'unlock':
      return <>{capsule('A capsule')} just unlocked!</>;
    case 'unlock_reminder':
      return <>{capsule('A capsule')} {unlockReminderText(item.capsules?.unlock_at, now)}</>;
    case 'reaction':
      return (
        <>
          {(item.reactionCount ?? 1) > 1
            ? `${item.reactionCount} people reacted to your photos in `
            : 'Someone reacted to your photo in '}
          {capsule('a capsule')}
        </>
      );
    case 'superlative_won':
      return <>You won an award in {capsule('a capsule')} 🎉</>;
    case 'superlative_closing_soon':
      return <>{votingClosingText(item.capsules?.superlative_voting_closes_at, now)}{capsule('a capsule')}</>;
    case 'superlative_suggested':
      return <>A new award category was suggested in {capsule('a capsule')}</>;
    case 'friend_accept':
      return <>{actor} accepted your friend request</>;
    case 'group_capsule':
      return <>A new capsule was started in {capsule('your group')}</>;
    case 'group_capsule_upcoming':
      return <>A new capsule for <Name>{item.groups?.name ?? 'your group'}</Name> starts soon</>;
    case 'contribution_activity':
      return <>{actor}{` added ${photos} to `}{capsule('your capsule')}</>;
    case 'contribution_nudge':
      return item.actor
        ? <>{actor}{` has added ${photos} to `}{capsule('a capsule')}{' — you haven’t added any yet'}</>
        : <>{'Don’t forget to add your photos to '}{capsule('a capsule')}</>;
    case 'capsule_started':
      return <>{capsule('Your capsule')} is open for photos now</>;
    default:
      return <>You were invited to {capsule('a capsule')}</>;
  }
}

/** One informational alert. Anything needing an answer is a NeedsAnswerCard. */
export default function AlertRow({ item, cover, now, onPress }: {
  item: DisplayNotification;
  cover?: SignedCover;
  now: number;
  onPress: () => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const { Icon, color } = badgeFor(item.type, accentColor);

  const isGroup = item.type === 'group_capsule' || item.type === 'group_capsule_upcoming';
  const pictureId = (item.type === 'group_capsule_upcoming' ? item.group_id : item.capsule_id) ?? item.id;
  const showsPerson =
    item.type === 'friend_accept' ||
    item.type === 'contribution_activity' ||
    (item.type === 'contribution_nudge' && !!item.actor);
  const thumbnail = showsPerson && item.type !== 'friend_accept' && !!item.actor;
  const Glyph = isGroup ? Users : item.capsules?.status === 'unlocked' ? LockOpen : Lock;

  return (
    <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={onPress} accessibilityRole="button">
      <View style={styles.pictureBox}>
        {showsPerson
          ? <PersonPicture name={item.actor?.display_name ?? 'Someone'} url={item.actor?.avatar_url} />
          : <CapsulePicture id={pictureId} cover={cover} Glyph={Glyph} />}
        <View style={[styles.badge, { backgroundColor: color }]}>
          <Icon size={12} color={color === accentColor ? onAccentColor : '#FFFFFF'} />
        </View>
      </View>
      <View style={styles.body}>
        <Text style={styles.text} numberOfLines={3} maxFontSizeMultiplier={1.3}>{sentence(item, now)}</Text>
        <Text style={styles.sub} maxFontSizeMultiplier={1.3}>{subLine(item.type, item.sent_at, now)}</Text>
      </View>
      {thumbnail && <CapsulePicture id={pictureId} cover={cover} size={44} radius={10} />}
      {item.type === 'invite' && (
        <View style={styles.joined}>
          <Check size={12} color="#30D158" />
          <Text style={styles.joinedText} maxFontSizeMultiplier={1.3}>Joined</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingHorizontal: 16, paddingVertical: 8 },
  pictureBox: { width: 52, height: 52 },
  picture: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  person: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#2A2A2A' },
  initial: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  badge: {
    position: 'absolute', left: 30, top: 30, width: 22, height: 22, borderRadius: 11,
    borderWidth: 2, borderColor: '#0A0A0A', alignItems: 'center', justifyContent: 'center',
  },
  body: { flex: 1, minWidth: 0, gap: 2 },
  text: { fontSize: 15, fontWeight: '400', lineHeight: 20, color: '#FFFFFF' },
  name: { fontWeight: '600' },
  sub: { fontSize: 13, fontWeight: '500', lineHeight: 17, color: '#888888' },
  joined: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: '#1A1A1A', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6,
  },
  joinedText: { fontSize: 12, fontWeight: '600', lineHeight: 16, color: '#888888' },
});
