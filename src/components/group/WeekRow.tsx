import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import PressableScale from '../PressableScale';
import { ChevronRight } from '../capsule/CapsuleIcons';
import { photoCount, STRIP_SIZE } from '../../lib/groupWeek';
import type { WeekPhotos } from '../../hooks/useWeekPhotos';

/** An opened capsule from the schedule: its dates, how many photos and a few of them. */
export default function WeekRow({ name, photos, onShow, onPress }: {
  name: string;
  /** Undefined until loaded. */
  photos?: WeekPhotos;
  /** The list has reached this row. */
  onShow: () => void;
  onPress: () => void;
}) {
  useEffect(() => { onShow(); }, []);
  const count = photos ? photoCount(photos.total) : null;
  const tiles = photos ? photos.covers : Array.from({ length: STRIP_SIZE }, () => null);

  return (
    <PressableScale
      style={styles.row}
      scaleTo={0.98}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count ? `${name}, ${count}` : name}
    >
      <View style={styles.header}>
        <Text style={styles.name} numberOfLines={2} maxFontSizeMultiplier={1.3}>{name}</Text>
        {count && <Text style={styles.count} maxFontSizeMultiplier={1.3}>{count}</Text>}
        <ChevronRight size={16} color="#888888" />
      </View>
      {tiles.length > 0 && (
        <View style={styles.strip}>
          {tiles.map((cover, i) => cover ? (
            <Image
              key={cover.cacheKey}
              source={{ uri: cover.url, cacheKey: cover.cacheKey }}
              style={styles.tile}
              contentFit="cover"
              transition={150}
            />
          ) : <View key={i} style={styles.tile} />)}
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 24 },
  name: { flex: 1, fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  count: { fontSize: 13, fontWeight: '500', color: '#888888' },
  strip: { flexDirection: 'row', gap: 2, height: 98, borderRadius: 14, overflow: 'hidden' },
  tile: { flex: 1, backgroundColor: '#1A1A1A' },
});
