import React from 'react';
import { Animated, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import PressableScale from '../PressableScale';
import { useTheme } from '../../context/ThemeContext';
import { useEntrance } from '../../lib/motion';
import { sessionStore } from '../../lib/sessionStore';
import { joinNames, photoWinnersName, winnerMeta } from '../../lib/awardsPhase';
import type { CategoryUI, WinnerRow } from '../../lib/awardsData';
import type { CapsuleAwards } from '../../hooks/useCapsuleAwards';
import { Trophy } from './CapsuleIcons';
import { Avatar, Divider, Play, Thumb, TrophyCircle, fullSource, styles as shared } from './AwardsParts';
import type { AwardsMember, AwardsPhoto } from './AwardsSheet';

type Entry = { category: CategoryUI; winners: WinnerRow[]; name: string; meta: string };

/** D5. The first single winning photo leads as a big card; the rest are rows. */
export default function AwardsWinners({ awards, members, photos, onOpenPhoto }: {
  awards: CapsuleAwards; members: AwardsMember[]; photos: AwardsPhoto[]; onOpenPhoto: (mediaId: string) => void;
}) {
  const userId = sessionStore.get()?.user.id;
  const memberById = new Map(members.map(m => [m.id, m]));
  const photoById = new Map(photos.map(p => [p.id, p]));
  const photoOf = (w: WinnerRow) => (w.target_media_id ? photoById.get(w.target_media_id) ?? null : null);
  const memberOf = (w: WinnerRow) => (w.target_user_id ? memberById.get(w.target_user_id) ?? null : null);

  const entries: Entry[] = awards.live.map(category => {
    const winners = awards.winners.filter(w => w.category_id === category.id);
    const name = winners.length === 0 ? 'No winner'
      : category.target_type === 'person'
        ? joinNames(winners.map(w => memberOf(w)?.name ?? 'Member'))
        : photoWinnersName(winners.map(w => {
            const p = photoOf(w);
            return {
              ownerName: (p && memberById.get(p.uploaderId)?.name) ?? null,
              mine: !!p && p.uploaderId === userId,
              isVideo: !!p?.isVideo,
            };
          }));
    return { category, winners, name, meta: winnerMeta(winners.length, winners[0]?.vote_count ?? 0) };
  });

  // Only a photo that is actually loaded can fill the card or be opened.
  const hero = entries.find(e => e.category.target_type === 'media' && e.winners.length === 1 && photoOf(e.winners[0]));
  const rows = entries.filter(e => e !== hero);

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {hero && <Hero entry={hero} photo={photoOf(hero.winners[0])!} onOpen={onOpenPhoto} />}
      <View>
        {rows.map((e, i) => (
          <Row key={e.category.id} index={i + 1} divider={i > 0} entry={e} photoOf={photoOf} memberOf={memberOf} onOpen={onOpenPhoto} />
        ))}
      </View>
    </ScrollView>
  );
}

function Hero({ entry, photo, onOpen }: { entry: Entry; photo: AwardsPhoto; onOpen: (id: string) => void }) {
  const { accentColor, onAccentColor } = useTheme();
  const { width } = useWindowDimensions();
  const enter = useEntrance(0);
  const source = fullSource(photo);
  return (
    <Animated.View style={enter}>
      <PressableScale
        style={[styles.hero, { width: width - 32 }]}
        scaleTo={0.98}
        onPress={() => onOpen(photo.id)}
        accessibilityRole="button"
        accessibilityLabel={`${entry.category.label}: ${entry.name}, ${entry.meta}. View full screen`}
      >
        {source ? <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} /> : null}
        <LinearGradient
          colors={['rgba(10,10,10,0)', 'rgba(10,10,10,0)', 'rgba(10,10,10,0.92)']}
          locations={[0, 0.35, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.badge, { backgroundColor: accentColor }]}><Trophy size={18} color={onAccentColor} /></View>
        {photo.isVideo && <View style={styles.play}><Play size={13} /></View>}
        <View style={styles.heroText}>
          <Text style={styles.heroLabel} numberOfLines={1} maxFontSizeMultiplier={1.3}>{entry.category.label}</Text>
          <Text style={styles.heroName} numberOfLines={1} maxFontSizeMultiplier={1.3}>{entry.name}</Text>
          <Text style={styles.heroLabel} maxFontSizeMultiplier={1.3}>{entry.meta}</Text>
        </View>
      </PressableScale>
    </Animated.View>
  );
}

function Row({ entry, index, divider, photoOf, memberOf, onOpen }: {
  entry: Entry; index: number; divider: boolean;
  photoOf: (w: WinnerRow) => AwardsPhoto | null;
  memberOf: (w: WinnerRow) => AwardsMember | null;
  onOpen: (id: string) => void;
}) {
  const enter = useEntrance(index);
  const { winners, category } = entry;
  const shown = winners.slice(0, 3);
  const tied = shown.length > 1;
  const isPhoto = category.target_type === 'media';
  const only = isPhoto && winners.length === 1 ? photoOf(winners[0]) : null;

  const lead = shown.length === 0 ? <TrophyCircle /> : (
    <View style={styles.lead}>
      {shown.map((w, i) => {
        const overlap = [i > 0 && styles.overlap, tied && styles.ringed];
        if (!isPhoto) {
          return <Avatar key={i} member={memberOf(w)} size={tied ? 44 : 56} fontSize={tied ? 18 : 22} style={overlap} />;
        }
        const p = photoOf(w);
        const thumb = <Thumb photo={p} size={tied ? 44 : 56} style={tied ? styles.ringed : undefined} />;
        return tied && p ? (
          <PressableScale
            key={i}
            style={i > 0 && styles.overlap}
            onPress={() => onOpen(p.id)}
            accessibilityRole="button"
            accessibilityLabel={`View winning ${p.isVideo ? 'video' : 'photo'} full screen`}
          >
            {thumb}
          </PressableScale>
        ) : <View key={i} style={i > 0 && styles.overlap}>{thumb}</View>;
      })}
    </View>
  );

  const body = (
    <View style={[shared.row, styles.row]}>
      {lead}
      <View style={shared.text}>
        <Text style={styles.label} numberOfLines={1} maxFontSizeMultiplier={1.3}>{category.label}</Text>
        <Text style={styles.name} numberOfLines={2} maxFontSizeMultiplier={1.3}>{entry.name}</Text>
        <Text style={shared.sub} maxFontSizeMultiplier={1.3}>{entry.meta}</Text>
      </View>
    </View>
  );

  return (
    <Animated.View style={enter}>
      {divider && <Divider />}
      {only ? (
        <PressableScale
          scaleTo={0.98}
          onPress={() => onOpen(only.id)}
          accessibilityRole="button"
          accessibilityLabel={`${category.label}: ${entry.name}, ${entry.meta}. View full screen`}
        >
          {body}
        </PressableScale>
      ) : body}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16 },
  hero: { height: 240, borderRadius: 16, overflow: 'hidden', backgroundColor: '#2A2A2A' },
  badge: { position: 'absolute', top: 16, right: 16, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  play: {
    position: 'absolute', top: 16, left: 16, width: 26, height: 26, borderRadius: 13,
    backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center',
  },
  heroText: { position: 'absolute', left: 16, right: 16, bottom: 16, gap: 3 },
  heroLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600' },
  heroName: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  row: { paddingVertical: 14 },
  lead: { flexDirection: 'row' },
  overlap: { marginLeft: -14 },
  ringed: { borderWidth: 3, borderColor: '#1A1A1A' },
  label: { color: '#888888', fontSize: 13, fontWeight: '600' },
  name: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
});
