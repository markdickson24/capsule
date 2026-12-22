import React, { useEffect, useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import type { FriendProfile } from '../../lib/friends';
import { haptics } from '../../lib/haptics';
import { heroUnits, paletteFor } from '../../lib/homeCapsules';
import { reduceMotion, springTo } from '../../lib/motion';
import { sessionStore } from '../../lib/sessionStore';
import { supabase } from '../../lib/supabase';
import { shortOpens } from '../../lib/createFlow';
import { Lock, Qr } from '../capsule/CapsuleIcons';
import InviteSheet from '../capsule/InviteSheet';
import { icon } from '../home/HomeIcons';
import { useNow } from '../home/useNow';
import PressableScale from '../PressableScale';
import CreateButton from './CreateButton';
import { Link } from './CreateIcons';
import { Face } from './PeopleStep';
import type { CreateDraft } from './types';

// Path data from the Figma frame's icon export.
const Tick = icon(16, 3, ['M13.3333 4L6 11.3333L2.66667 8']);

const CARD_HEIGHT = 232;
const FACES = 5;

/** 0 = not arrived, 1 = in place. Springs once, `delay` after the screen appears. */
function useArrival(delay: number, spring: 'enter' | 'bounce' = 'enter') {
  const t = useRef(new Animated.Value(reduceMotion() ? 1 : 0)).current;
  useEffect(() => { springTo(t, 1, spring, delay); }, []);
  return t;
}

const rise = (t: Animated.Value) => ({
  opacity: t.interpolate({ inputRange: [0, 0.6], outputRange: [0, 1], extrapolate: 'clamp' }),
  transform: [
    { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
    { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
  ],
});

/** The signed-in user's own name and photo, for the first face on the card. */
function useMe() {
  const user = sessionStore.get()?.user;
  const [me, setMe] = useState({
    id: user?.id ?? '',
    name: (user?.user_metadata?.display_name as string | undefined) ?? '',
    avatarUrl: null as string | null,
  });
  useEffect(() => {
    if (!user) return;
    let alive = true;
    supabase.from('users').select('display_name, avatar_url').eq('id', user.id).maybeSingle()
      .then(({ data }) => {
        if (alive && data) setMe({ id: user.id, name: data.display_name, avatarUrl: data.avatar_url });
      });
    return () => { alive = false; };
  }, []);
  return me;
}

/**
 * A group capsule takes its people from the group, so none of them are in
 * `invited`: ask who actually got in.
 */
function useGroupMembers(capsuleId: string, isGroup: boolean, myId: string) {
  const [members, setMembers] = useState<FriendProfile[]>([]);
  useEffect(() => {
    if (!isGroup) return;
    let alive = true;
    supabase.from('capsule_members').select('user_id, users(display_name, avatar_url)').eq('capsule_id', capsuleId).not('joined_at', 'is', null)
      .then(({ data }) => {
        if (!alive || !data) return;
        setMembers(data.filter((r: any) => r.user_id !== myId).map((r: any) => ({
          id: r.user_id, display_name: r.users?.display_name ?? '', avatar_url: r.users?.avatar_url ?? null,
        })));
      });
    return () => { alive = false; };
  }, []);
  return members;
}

function opensText(d: CreateDraft): string {
  if (d.unlockMode === 'proximity') return 'Opens when you’re all together';
  if (d.unlockMode === 'both') return `Opens ${shortOpens(d)}, once you’re together`;
  return `Opens ${shortOpens(d)}`;
}

export default function SealedView({ draft, capsuleId, invited, hasPending, onDone, onAddPhoto, onOpenCapsule }: {
  draft: CreateDraft;
  capsuleId: string;
  /** Only the invites that went through. */
  invited: FriendProfile[];
  hasPending: boolean;
  onDone: (card: any) => void;
  onAddPhoto: () => void;
  onOpenCapsule: () => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const me = useMe();
  const members = useGroupMembers(capsuleId, !!draft.group, me.id);
  const card = useRef<View>(null);
  const [sheet, setSheet] = useState<{ open: boolean; qr: boolean }>({ open: false, qr: false });

  const timed = draft.unlockMode !== 'proximity';
  const now = useNow(60_000, draft.unlockAt.getTime());
  const units = timed ? heroUnits(draft.unlockAt.toISOString(), now) : [];

  const stamp = useArrival(80, 'bounce');
  const heading = useArrival(160);
  const settle = useArrival(240);
  const first = useArrival(340);
  const second = useArrival(draft.group || invited.length ? 410 : 340);
  const last = useArrival(480);
  useEffect(() => { haptics.success(); }, []);

  const group = draft.group;
  const people = group ? members : invited;
  const n = people.length;
  const groupName = group?.name?.trim() || 'your group';
  const who = group
    ? (n ? `You + ${n} from ${groupName}` : `You · ${groupName}`)
    : (n ? `You + ${n} invited` : 'Just you so far');
  const faces = [
    { ...me, color: '#3A3A3A' as string | undefined },
    ...people.map(p => ({ id: p.id, name: p.display_name, avatarUrl: p.avatar_url, color: undefined })),
  ].slice(0, FACES);

  const uploadsOpen = !draft.startAt || draft.startAt.getTime() <= now;
  const addPhoto = uploadsOpen && !hasPending;

  const outline = (label: string, Icon: typeof Qr, qr: boolean) => (
    <PressableScale
      style={styles.outline}
      onPress={() => setSheet({ open: true, qr })}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Icon size={18} color="#FFFFFF" strokeWidth={2} />
      <Text style={styles.outlineText} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>{label}</Text>
    </PressableScale>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <PressableScale
            style={styles.done}
            onPress={() => onDone(card.current)}
            accessibilityRole="button"
            accessibilityLabel="Done"
          >
            <Text style={styles.doneText} maxFontSizeMultiplier={1.3}>Done</Text>
          </PressableScale>
        </View>

        <Animated.View
          style={[styles.badge, { backgroundColor: `${accentColor}29` }, {
            opacity: stamp.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: 'clamp' }),
            transform: [{ scale: stamp.interpolate({ inputRange: [0, 1], outputRange: [1.8, 1] }) }],
          }]}
        >
          <View style={[styles.seal, { backgroundColor: accentColor }]}>
            <Lock size={28} color={onAccentColor} strokeWidth={2.2} />
          </View>
        </Animated.View>

        <Animated.View style={[styles.headings, rise(heading)]}>
          <Text style={styles.sealed} accessibilityRole="header" maxFontSizeMultiplier={1.3}>Sealed</Text>
          <Text style={styles.opens} maxFontSizeMultiplier={1.3}>{opensText(draft)}</Text>
        </Animated.View>

        <Animated.View style={rise(settle)}>
          {/* Done hands this view to CapsuleMorph: its bounds are exactly the picture's. */}
          <View ref={card} collapsable={false} style={[styles.card, { width: width - 32 }]}>
            <LinearGradient colors={paletteFor(capsuleId).hero} start={{ x: 0.2, y: 0.1 }} end={{ x: 0.8, y: 0.9 }} style={StyleSheet.absoluteFill} />
            {draft.coverUri ? <Image source={{ uri: draft.coverUri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
            <LinearGradient
              colors={['rgba(0,0,0,0.3)', 'rgba(0,0,0,0.15)', 'rgba(0,0,0,0.88)']}
              locations={[0, 0.35, 1]}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.pill}>
              <Lock size={13} color="#FFFFFF" strokeWidth={2.2} />
              <Text style={styles.pillText} maxFontSizeMultiplier={1.3}>
                {draft.surprise ? 'Locked · surprise mode' : 'Locked'}
              </Text>
            </View>
            <View style={styles.face}>
              <Text style={styles.cardTitle} numberOfLines={1} maxFontSizeMultiplier={1.3}>{draft.title.trim()}</Text>
              <View style={styles.countdown}>
                {units.length ? units.map((u, i) => (
                  <View key={i} style={styles.unit}>
                    <Text style={styles.value} maxFontSizeMultiplier={1.3}>{u.value}</Text>
                    <Text style={styles.unitText} maxFontSizeMultiplier={1.3}>{u.unit}</Text>
                  </View>
                )) : (
                  <Text style={styles.together} numberOfLines={1} maxFontSizeMultiplier={1.3}>
                    {timed ? 'Ready to open' : 'Opens when you’re together'}
                  </Text>
                )}
              </View>
              <View style={styles.members}>
                <View style={styles.stack}>
                  {faces.map((f, i) => (
                    <Face
                      key={f.id || i}
                      id={f.id}
                      name={f.name}
                      avatarUrl={f.avatarUrl}
                      color={f.color}
                      size={30}
                      fontSize={11}
                      style={[styles.ring, i > 0 && styles.overlap]}
                    />
                  ))}
                </View>
                <Text style={styles.who} numberOfLines={1} maxFontSizeMultiplier={1.3}>{who}</Text>
              </View>
            </View>
          </View>
        </Animated.View>

        {n > 0 ? (
          <Animated.View style={[styles.sent, rise(first)]}>
            <View style={styles.sentTick}><Tick size={16} color="#30D158" /></View>
            <View style={styles.sentText}>
              <Text style={styles.sentTitle} maxFontSizeMultiplier={1.3}>
                {group
                  ? `${n} ${n === 1 ? 'member' : 'members'} added`
                  : `${n} ${n === 1 ? 'invite' : 'invites'} sent`}
              </Text>
              <Text style={styles.sentSub} maxFontSizeMultiplier={1.3}>
                {group ? `Everyone from ${groupName} is already in` : 'They’ll get a notification to join'}
              </Text>
            </View>
          </Animated.View>
        ) : null}

        <Animated.View style={[styles.shares, rise(second)]}>
          {outline('Share invite link', Link, false)}
          {outline('Show QR', Qr, true)}
        </Animated.View>
      </ScrollView>

      <Animated.View style={[styles.footer, { paddingBottom: Math.max(insets.bottom + 2, 16) }, rise(last)]}>
        <CreateButton
          label={addPhoto ? 'Add the first photo' : 'Open capsule'}
          icon={addPhoto ? 'camera' : undefined}
          onPress={addPhoto ? onAddPhoto : onOpenCapsule}
        />
      </Animated.View>

      <InviteSheet
        visible={sheet.open}
        onClose={() => setSheet(s => ({ ...s, open: false }))}
        initialQR={sheet.qr}
        capsuleId={capsuleId}
        title={draft.title.trim()}
        // Link and QR only: people were picked on the step before.
        isOwner={false}
        existingMemberIds={[]}
        ownerTier="free"
        onInvited={() => {}}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0A0A0A' },
  scroll: { flex: 1 },
  content: { alignItems: 'center', gap: 18, paddingHorizontal: 16, paddingBottom: 12 },
  topBar: { alignSelf: 'stretch', alignItems: 'flex-end' },
  done: { width: 60, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  doneText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  badge: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
  seal: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  headings: { alignItems: 'center', gap: 4 },
  sealed: { fontSize: 34, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.68 },
  opens: { fontSize: 16, fontWeight: '500', color: '#888888', textAlign: 'center' },
  card: { height: CARD_HEIGHT, borderRadius: 26, overflow: 'hidden' },
  pill: {
    position: 'absolute', left: 16, top: 16, flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(0,0,0,0.45)', paddingLeft: 10, paddingRight: 12, paddingVertical: 7, borderRadius: 999,
  },
  pillText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  // Hangs from the bottom, so large text grows upwards instead of into the row below.
  face: { position: 'absolute', left: 20, right: 20, bottom: 20 },
  cardTitle: { fontSize: 24, lineHeight: 29, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.48 },
  countdown: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 3, minHeight: 41 },
  unit: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  value: { fontSize: 34, fontWeight: '900', color: '#FFFFFF', letterSpacing: -1.36, fontVariant: ['tabular-nums'] },
  unitText: { fontSize: 13, fontWeight: '700', color: 'rgba(255,255,255,0.7)' },
  together: { flex: 1, fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  members: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 5 },
  stack: { flexDirection: 'row' },
  ring: { borderWidth: 2, borderColor: 'rgba(0,0,0,0.6)' },
  overlap: { marginLeft: -8 },
  who: { flex: 1, fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.85)' },
  sent: {
    alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#1A1A1A', borderWidth: 1, borderColor: '#2A2A2A', borderRadius: 16,
    paddingHorizontal: 14, paddingVertical: 12,
  },
  sentTick: {
    width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(48,209,88,0.18)',
    alignItems: 'center', justifyContent: 'center',
  },
  sentText: { flex: 1, gap: 2 },
  sentTitle: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  sentSub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  shares: { alignSelf: 'stretch', flexDirection: 'row', gap: 10 },
  outline: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderWidth: 1, borderColor: '#3A3A3A', borderRadius: 16, paddingVertical: 15, paddingHorizontal: 10,
  },
  outlineText: { flexShrink: 1, fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  footer: { paddingHorizontal: 16, paddingTop: 8 },
});
