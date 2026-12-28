import React, { useRef } from 'react';
import { Animated, View, Text, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '../../context/ThemeContext';
import { LockIcon } from '../OutlineIcons';
import { useNow } from '../home/useNow';
import { sealedCard, SealedChoice } from '../../lib/profileTimeline';
import { paletteFor } from '../../lib/homeCapsules';
import PressableScale from '../PressableScale';
import type { MorphOrigin } from '../CapsuleMorph';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';

export default function SealedCard({ choice, count, cover, onPress }: {
  choice: SealedChoice;
  count: number | null;
  /** The owner's cover, once signed. */
  cover?: { url: string; cacheKey: string } | null;
  onPress: (capsuleId: string, origin: MorphOrigin) => void;
}) {
  const row = useRef<any>(null);
  const tile = useRef<View>(null);
  const shown = useRef(new Animated.Value(1)).current;
  const { accentColor } = useTheme();
  const now = useNow(60_000, choice.kind === 'dated' ? new Date(choice.targetAt).getTime() : undefined);
  const card = sealedCard(choice, count, now);
  const content = (
    <>
      {/* No ref without a cover: this is also drawn in the flying copy, which would take it. */}
      <Animated.View ref={cover ? tile : undefined} collapsable={false} style={[styles.tile, { backgroundColor: `${accentColor}26` }, cover && { opacity: shown }]}>
        {cover ? (
          <>
            <Image source={{ uri: cover.url, cacheKey: cover.cacheKey }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
            <View style={styles.scrim} />
          </>
        ) : null}
        <LockIcon size={22} color={cover ? '#FFFFFF' : accentColor} />
      </Animated.View>
      <View style={styles.text}>
        <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1}>{card.title}</Text>
        {card.subtitle ? <Text style={styles.subtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>{card.subtitle}</Text> : null}
      </View>
      {card.countdown ? (
        <View style={styles.right}>
          <Text style={[styles.countdown, { color: accentColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{card.countdown}</Text>
          {card.caption ? <Text style={styles.caption} maxFontSizeMultiplier={MAX_FONT_SCALE}>{card.caption}</Text> : null}
        </View>
      ) : null}
    </>
  );
  return (
    <PressableScale
      ref={row}
      shown={cover ? undefined : shown}
      style={styles.card}
      scaleTo={0.97}
      // With a cover the screen grows out of its tile, without one out of the card.
      onPress={() => onPress(choice.id, {
        node: cover ? tile.current : row.current, radius: cover ? 12 : 16,
        colors: paletteFor(choice.id).tile, cover,
        icon: choice.kind === 'together' ? 'together' : 'lock',
        glyph: cover ? 22 : undefined, scrim: true, shown,
        ...(!cover && {
          veil: <View style={[StyleSheet.absoluteFill, styles.surface]} />,
          face: <View style={[StyleSheet.absoluteFill, styles.card, styles.clear]}>{content}</View>,
        }),
      })}
      accessibilityRole="button"
      accessibilityLabel={[card.title, card.subtitle, card.countdown, card.caption].filter(Boolean).join(', ')}
    >
      {content}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#1A1A1A',
    borderRadius: 16, padding: 14, paddingRight: 16,
  },
  // Square: the moving window rounds the corners.
  surface: { backgroundColor: '#1A1A1A' },
  clear: { backgroundColor: 'transparent' },
  tile: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)' },
  text: { flex: 1, gap: 3 },
  title: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  subtitle: { fontSize: 13, color: '#888888' },
  right: { alignItems: 'flex-end', gap: 2 },
  countdown: { fontSize: 20, fontWeight: '700' },
  caption: { fontSize: 12, color: '#888888' },
});
