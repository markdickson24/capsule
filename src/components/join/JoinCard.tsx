import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import CapsuleCover from '../CapsuleCover';
import PersonAvatar from '../profile/PersonAvatar';
import PressableScale from '../PressableScale';
import MainButton from '../MainButton';
import { AlertCircle } from '../PeopleIcons';
import { fetchJoinCover } from '../../lib/joinCapsule';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import { CARD, GRADIENT_SHADE, JoinPreview, memberLine, openingLine, PHOTO_FADE } from '../../lib/joinPreview';

const FADE_COLORS = PHOTO_FADE.alphas.map(a => `rgba(0,0,0,${a})`) as [string, string, ...string[]];

/** Signed cover URL, once it arrives. An answer for an earlier capsule is dropped. */
function useJoinCover({ id, hasCover }: JoinPreview): string | null {
  const [cover, setCover] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!hasCover) return;
    let stale = false;
    fetchJoinCover(id).then(url => { if (!stale && url) setCover({ id, url }); });
    return () => { stale = true; };
  }, [id, hasCover]);
  return hasCover && cover?.id === id ? cover.url : null;
}

/** What you are being asked to join. Shared by the scanner and the join sheet. */
export default function JoinCard({ preview }: { preview: JoinPreview }) {
  const url = useJoinCover(preview);
  const opening = openingLine(preview, Date.now());
  const member = preview.alreadyMember;
  const scale = { maxFontSizeMultiplier: CARD.maxFontScale };

  return (
    <CapsuleCover capsuleId={preview.id} cover={url ? { url } : null} palette="hero" style={styles.card}>
      {url ? (
        <LinearGradient colors={FADE_COLORS} locations={[...PHOTO_FADE.locations]} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.shade]} />
      )}
      <Text style={styles.eyebrow} {...scale}>{member ? 'You’re already in' : 'You’ve been invited to join'}</Text>
      <Text style={styles.title} numberOfLines={2} {...scale}>{preview.title}</Text>
      {opening ? <Text style={styles.opening} {...scale}>{opening}</Text> : null}
      {member ? (
        <Text style={[styles.people, styles.peopleAlone]} numberOfLines={1} {...scale}>{memberLine(preview.memberCount)}</Text>
      ) : (
        <View style={styles.owner}>
          <PersonAvatar id={preview.ownerName} name={preview.ownerName} url={preview.ownerAvatar} size={CARD.avatar} fontSize={13} />
          <Text style={[styles.people, styles.ownerText]} numberOfLines={1} {...scale}>
            by {preview.ownerName} · {memberLine(preview.memberCount)}
          </Text>
        </View>
      )}
    </CapsuleCover>
  );
}

export function JoinError({ message }: { message: string }) {
  return (
    <View style={styles.error} accessibilityLiveRegion="polite">
      <AlertCircle size={18} color="#FF3B30" />
      <Text style={styles.errorText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{message}</Text>
    </View>
  );
}

/** The white pill and the text button under the card. */
export function JoinButtons({ member, joining, full, onAccept, onOpen, onDismiss }: {
  member: boolean;
  joining: boolean;
  /** The capsule has no room, so trying again can't work. */
  full: boolean;
  onAccept: () => void;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const off = !member && (joining || full);
  return (
    <View style={styles.buttons}>
      <JoinPill
        label={member ? 'Open capsule' : 'Join capsule'}
        onPress={member ? onOpen : onAccept}
        busy={joining}
        disabled={off}
        dim={!member && full}
      />
      <PressableScale
        style={styles.textButton}
        onPress={onDismiss}
        disabled={joining}
        accessibilityRole="button"
        accessibilityState={{ disabled: joining }}
      >
        <Text style={styles.textButtonLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>{member ? 'Done' : 'Not now'}</Text>
      </PressableScale>
    </View>
  );
}

export function JoinPill({ label, onPress, busy = false, disabled = false, dim = false }: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  dim?: boolean;
}) {
  return (
    // The style's opacity wins over MainButton's: only `dim` dims.
    <MainButton label={label} onPress={onPress} loading={busy} disabled={disabled} style={dim ? styles.dim : styles.solid} />
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: CARD.minHeight, borderRadius: 22, justifyContent: 'flex-end', alignItems: 'stretch',
    paddingTop: CARD.padTop, paddingBottom: CARD.padBottom, paddingHorizontal: 20,
  },
  shade: { backgroundColor: `rgba(0,0,0,${GRADIENT_SHADE})` },
  eyebrow: { fontSize: 13, lineHeight: CARD.eyebrowLine, fontWeight: '600', color: `rgba(255,255,255,${CARD.eyebrowAlpha})` },
  title: { marginTop: CARD.titleGap, fontSize: 26, lineHeight: CARD.titleLine, fontWeight: '800', letterSpacing: -0.4, color: '#FFFFFF' },
  opening: { marginTop: CARD.openingGap, fontSize: 15, lineHeight: CARD.openingLine, fontWeight: '600', color: '#FFFFFF' },
  owner: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: CARD.ownerGap },
  ownerText: { flex: 1 },
  people: { fontSize: 14, fontWeight: '500', color: 'rgba(255,255,255,0.9)' },
  peopleAlone: { marginTop: CARD.ownerGap },
  error: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 16, paddingHorizontal: 4 },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '500', color: '#FF3B30' },
  buttons: { marginTop: 12, gap: 6 },
  dim: { opacity: 0.4 },
  solid: { opacity: 1 },
  textButton: { height: 48, alignItems: 'center', justifyContent: 'center' },
  textButtonLabel: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
});
