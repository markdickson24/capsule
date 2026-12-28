import React, { memo, useRef } from 'react';
import { Animated, View, Text, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Play } from '../capsule/CapsuleIcons';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import type { Tile, TimelineSection } from '../../lib/profileTimeline';
import { paletteFor } from '../../lib/homeCapsules';
import PressableScale from '../PressableScale';
import type { MorphOrigin } from '../CapsuleMorph';

function MosaicTile({ tile, style }: { tile: Tile; style: object }) {
  return (
    <View style={[styles.tile, style]}>
      <Image
        source={{ uri: tile.url, cacheKey: tile.key }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey={tile.key}
      />
      {tile.isVideo && (
        <View style={styles.play}>
          <Play size={12} color="#FFFFFF" />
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
  onPress: (capsuleId: string, origin: MorphOrigin) => void;
}) {
  const mosaic = useRef<View>(null);
  const shown = useRef(new Animated.Value(1)).current;
  const { title, count, heading } = section;
  const memories = count === null ? null : `${count} ${count === 1 ? 'memory' : 'memories'}`;
  return (
    <PressableScale
      style={styles.section}
      scaleTo={0.98}
      // The capsule's screen grows out of the mosaic, showing its first picture.
      onPress={() => onPress(section.id, {
        node: mosaic.current, radius: 16, colors: paletteFor(section.id).tile, icon: 'opened',
        cover: { url: section.tiles[0].url, cacheKey: section.tiles[0].key },
        shown, face: <Mosaic tiles={section.tiles} layout={section.layout} />,
      })}
      accessibilityRole="button"
      accessibilityLabel={[heading, title, memories].filter(Boolean).join(', ')}
    >
      <View style={styles.header}>
        {heading ? <Text style={styles.month} maxFontSizeMultiplier={MAX_FONT_SCALE}>{heading}</Text> : null}
        <View style={styles.meta}>
          <Text style={[styles.metaText, styles.metaTitle]} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1}>{title}</Text>
          {count === null ? null : <Text style={styles.metaText} maxFontSizeMultiplier={MAX_FONT_SCALE}> · {count}</Text>}
        </View>
      </View>
      <Animated.View ref={mosaic} collapsable={false} style={{ opacity: shown }}>
        <Mosaic tiles={section.tiles} layout={section.layout} />
      </Animated.View>
    </PressableScale>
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
