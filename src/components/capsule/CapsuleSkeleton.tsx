import React from 'react';
import { StyleSheet, View } from 'react-native';
import SkeletonBox from '../Skeleton';
import { MOSAIC_GAP, mosaicSizes } from '../../lib/capsuleMosaic';

/** Vertical places shared by the loaded screen and its placeholder, from the stats row down. */
export const BUTTONS_BELOW_STATS = 78;
export const BUTTON_SIZE = 52;
export const HEADING_GAP = 22;
export const HEADING_HEIGHT = 24;
export const GRID_GAP = 14;

/** Placeholders from the stats row down, in the loaded screen's own places. */
export default function CapsuleSkeleton({ statsTop, width }: { statsTop: number; width: number }) {
  const { small, large } = mosaicSizes(width);
  return (
    <View style={{ paddingTop: statsTop }}>
      <View style={[styles.stats, { height: BUTTONS_BELOW_STATS }]}>
        {[0, 1, 2].map(i => <SkeletonBox key={i} width={56} height={42} borderRadius={10} />)}
      </View>
      <View style={styles.buttons}>
        <SkeletonBox height={BUTTON_SIZE} borderRadius={26} style={{ flex: 1 }} width="auto" />
        <SkeletonBox width={BUTTON_SIZE} height={BUTTON_SIZE} borderRadius={26} />
        <SkeletonBox width={BUTTON_SIZE} height={BUTTON_SIZE} borderRadius={26} />
      </View>
      <View style={styles.heading}>
        <SkeletonBox width={140} height={17} borderRadius={6} />
      </View>
      <View style={{ flexDirection: 'row', gap: MOSAIC_GAP }}>
        <SkeletonBox width={large} height={large} borderRadius={0} />
        <View style={{ gap: MOSAIC_GAP }}>
          <SkeletonBox width={small} height={small} borderRadius={0} />
          <SkeletonBox width={small} height={small} borderRadius={0} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 36 },
  buttons: { flexDirection: 'row', gap: 10, paddingHorizontal: 16 },
  heading: { marginTop: HEADING_GAP, height: HEADING_HEIGHT, marginBottom: GRID_GAP, paddingHorizontal: 16, justifyContent: 'center' },
});
