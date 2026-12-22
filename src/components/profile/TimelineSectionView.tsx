import React, { memo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { Tile, TimelineSection } from '../../lib/profileTimeline';

function MosaicTile({ tile, style }: { tile: Tile; style: object }) {
  return (
    <View style={[styles.tile, style]}>
      <Image
        source={{ uri: tile.url, cacheKey: tile.key }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        cachePolicy="disk"
        recyclingKey={tile.key}
      />
      {tile.isVideo && (
        <View style={styles.play}>
          <Ionicons name="play" size={12} color="#FFFFFF" />
        </View>
      )}
    </View>
  );
}

function Mosaic({ tiles, layout }: Pick<TimelineSection, 'tiles' | 'layout'>) {
  if (layout === 'large-left') {
    return (
      <View style={[styles.mosaic, styles.large]}>
        <MosaicTile tile={tiles[0]} style={styles.twoThirds} />
        <View style={styles.stack}>
          <MosaicTile tile={tiles[1]} style={styles.fill} />
          <MosaicTile tile={tiles[2]} style={styles.fill} />
        </View>
      </View>
    );
  }
  const style = layout === 'three' ? styles.square : styles.fill;
  return (
    <View style={[styles.mosaic, layout === 'two' && styles.two, layout === 'one' && styles.one]}>
      {tiles.map(t => <MosaicTile key={t.id} tile={t} style={style} />)}
    </View>
  );
}

function TimelineSectionView({ section, onPress }: {
  section: TimelineSection;
  onPress: (capsuleId: string) => void;
}) {
  const { title, count, heading } = section;
  const memories = count === null ? null : `${count} ${count === 1 ? 'memory' : 'memories'}`;
  return (
    <TouchableOpacity
      style={styles.section}
      activeOpacity={0.8}
      onPress={() => onPress(section.id)}
      accessibilityRole="button"
      accessibilityLabel={[heading, title, memories].filter(Boolean).join(', ')}
    >
      <View style={styles.header}>
        {heading ? <Text style={styles.month}>{heading}</Text> : null}
        <View style={styles.meta}>
          <Text style={[styles.metaText, styles.metaTitle]} numberOfLines={1}>{title}</Text>
          {count === null ? null : <Text style={styles.metaText}> · {count}</Text>}
        </View>
      </View>
      <Mosaic tiles={section.tiles} layout={section.layout} />
    </TouchableOpacity>
  );
}

export default memo(TimelineSectionView);

const styles = StyleSheet.create({
  section: { gap: 10 },
  header: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  month: { fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  meta: { flex: 1, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end' },
  metaText: { fontSize: 13, color: '#888888' },
  metaTitle: { flexShrink: 1 },
  mosaic: { flexDirection: 'row', gap: 3, borderRadius: 16, overflow: 'hidden' },
  large: { height: 235 },
  two: { height: 140 },
  one: { height: 200 },
  stack: { flex: 1, gap: 3 },
  twoThirds: { flex: 2 },
  fill: { flex: 1 },
  square: { flex: 1, aspectRatio: 1 },
  tile: { backgroundColor: '#1A1A1A', overflow: 'hidden' },
  play: {
    position: 'absolute', left: 8, bottom: 8, width: 22, height: 22, borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center',
  },
});
