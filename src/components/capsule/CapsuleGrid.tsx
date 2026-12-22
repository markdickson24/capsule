import React, { useCallback, useEffect, useMemo } from 'react';
import { Animated, FlatListProps, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import PressableScale from '../PressableScale';
import { Lock } from './CapsuleIcons';
import { blockHeight, blockTiles, MOSAIC_GAP, MosaicBlock, mosaicBlocks, mosaicLayout, mosaicSizes } from '../../lib/capsuleMosaic';
import type { FlipQueue } from '../../lib/capsuleScreen';
import { EASE_OUT } from '../../lib/motion';

export type GridTile = { id: string; uri?: string; cacheKey?: string; isVideo: boolean };

type TileProps = {
  index: number;
  total: number;
  x: number;
  y: number;
  size: number;
  large: boolean;
  /** Missing while the capsule is locked, or its photos are still on the way. */
  id?: string;
  uri?: string;
  cacheKey?: string;
  isVideo?: boolean;
  locked: boolean;
  flip: FlipQueue | null;
  onPress: (index: number) => void;
  onLongPress: () => void;
};

const Tile = React.memo(function Tile({
  index, total, x, y, size, large, id, uri, cacheKey, isVideo, locked, flip, onPress, onLongPress,
}: TileProps) {
  // Read once per reveal: a tile that has already flipped stays flipped.
  const waiting = useMemo(() => !!flip?.waiting(index), [flip, index]);
  const t = useMemo(() => new Animated.Value(waiting ? 0 : 1), [waiting, flip]);

  useEffect(() => {
    if (!waiting || !flip) return;
    return flip.register(index, () => {
      Animated.timing(t, { toValue: 1, duration: 260, easing: EASE_OUT, useNativeDriver: true }).start();
    });
  }, [flip, waiting, t, index]);

  // Nothing to wait for on a tile with no picture (a video without a frame).
  useEffect(() => {
    if (waiting && id && !uri) flip?.ready(index);
  }, [waiting, flip, id, uri, index]);

  const ready = useCallback(() => flip?.ready(index), [flip, index]);
  const lockFace = (locked || waiting) && (
    <Animated.View
      style={[styles.face, waiting && {
        opacity: t.interpolate({ inputRange: [0, 0.5, 0.51, 1], outputRange: [1, 1, 0, 0] }),
        transform: [{ scaleX: t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.02, 0.02] }) }],
      }]}
    >
      <Lock size={large ? 30 : 18} color="#555555" strokeWidth={large ? 3.33 : 2} />
    </Animated.View>
  );
  const frame = { left: x, top: y, width: size, height: size };

  if (!id) {
    return (
      <View
        style={[styles.tile, frame]}
        testID={locked ? `locked-tile-${index}` : undefined}
        accessible={locked}
        accessibilityLabel={locked ? 'Locked memory' : undefined}
      >
        {lockFace}
      </View>
    );
  }

  return (
    <PressableScale
      testID={`capsule-thumb-${index}`}
      style={[styles.tile, frame]}
      onPress={() => onPress(index)}
      onLongPress={onLongPress}
      haptic={false}
      accessibilityRole="button"
      accessibilityLabel={`${isVideo ? 'Video' : 'Photo'} ${index + 1} of ${total}`}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, waiting && {
          opacity: t.interpolate({ inputRange: [0, 0.5, 0.51, 1], outputRange: [0, 0, 1, 1] }),
          transform: [{ scaleX: t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.02, 0.02, 1] }) }],
        }]}
      >
        {uri ? (
          <Image
            source={{ uri, cacheKey }}
            recyclingKey={id}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={waiting ? 0 : 150}
            onDisplay={waiting ? ready : undefined}
            onError={waiting ? ready : undefined}
          />
        ) : null}
        {isVideo ? (
          <View style={styles.video}>
            <Ionicons name="play" size={large ? 26 : 18} color="#FFFFFF" />
          </View>
        ) : null}
      </Animated.View>
      {lockFace}
    </PressableScale>
  );
});

type Props = {
  listRef?: React.Ref<any>;
  /** How many tiles there are, pictures or not. */
  count: number;
  tiles: GridTile[];
  locked: boolean;
  flip: FlipQueue | null;
  width: number;
  header: React.ReactElement;
  /** Measured height of `header`, for getItemLayout. */
  headerHeight: number;
  footer?: React.ReactElement | null;
  bottomPadding: number;
  onPressTile: (index: number) => void;
  onLongPressTile: () => void;
  onScroll: FlatListProps<MosaicBlock>['onScroll'];
  refreshControl: FlatListProps<MosaicBlock>['refreshControl'];
};

/** The capsule screen's one scrolling list: everything above, then the mosaic. */
export default function CapsuleGrid({
  listRef, count, tiles, locked, flip, width, header, headerHeight, footer, bottomPadding,
  onPressTile, onLongPressTile, onScroll, refreshControl,
}: Props) {
  const blocks = useMemo(() => mosaicBlocks(count), [count]);
  const layout = useMemo(() => mosaicLayout(blocks, width, headerHeight), [blocks, width, headerHeight]);
  const { small } = mosaicSizes(width);

  const renderItem = useCallback(({ item: block }: { item: MosaicBlock }) => (
    <View style={{ height: blockHeight(block, width), marginBottom: MOSAIC_GAP }}>
      {blockTiles(block, width).map(f => {
        const tile = tiles[f.index];
        return (
          <Tile
            key={f.index}
            index={f.index}
            total={count}
            x={f.x}
            y={f.y}
            size={f.size}
            large={f.size > small}
            id={tile?.id}
            uri={tile?.uri}
            cacheKey={tile?.cacheKey}
            isVideo={tile?.isVideo}
            locked={locked}
            flip={flip}
            onPress={onPressTile}
            onLongPress={onLongPressTile}
          />
        );
      })}
    </View>
  ), [tiles, locked, flip, width, small, count, onPressTile, onLongPressTile]);

  return (
    <Animated.FlatList
      ref={listRef}
      data={blocks}
      keyExtractor={(b: MosaicBlock) => String(b.start)}
      renderItem={renderItem}
      getItemLayout={(_: unknown, index: number) => layout[index]}
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      initialNumToRender={4}
      maxToRenderPerBatch={4}
      windowSize={7}
      onScroll={onScroll}
      scrollEventThrottle={16}
      refreshControl={refreshControl}
      contentInsetAdjustmentBehavior="never"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: bottomPadding }}
    />
  );
}

const styles = StyleSheet.create({
  tile: { position: 'absolute', backgroundColor: '#1A1A1A', overflow: 'hidden' },
  face: { ...StyleSheet.absoluteFillObject, backgroundColor: '#1A1A1A', alignItems: 'center', justifyContent: 'center' },
  video: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)' },
});
