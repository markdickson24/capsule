import React, { useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MainButton from '../MainButton';
import { Camera, Play, Share, Trophy } from '../capsule/CapsuleIcons';
import type { MediaItem } from '../capsule/MediaViewer';
import type { MainAction } from '../../lib/capsuleScreen';
import { endPrints } from '../../lib/relive';
import { stillSource } from './ReliveSlide';

/** Figma's frame: 393 wide, and 413 from under the close button to the heading. */
const FRAME_W = 393;
const AREA_TOP = 115;
const AREA_H = 413;

/** [centre x, centre y, width, degrees] by how many prints there are, back to front. */
const LAYOUTS: [number, number, number, number][][] = [
  [],
  [[196.5, 318, 248, -4]],
  [[150, 262, 196, -7], [243, 372, 196, 5]],
  [[129, 234.8, 168, -7], [276, 241.1, 160, 6], [196.5, 390, 188, -4]],
  [[129, 234.8, 168, -7], [276, 241.1, 160, 6], [113.5, 408.3, 164, 5], [277.2, 368.3, 188, -4]],
];

function Print({ item, box: [x, y, width, deg], scale, left, top }: {
  item: MediaItem; box: [number, number, number, number]; scale: number; left: number; top: number;
}) {
  const w = width * scale;
  const h = w * 1.14;
  const border = 8 * scale;
  const source = stillSource(item)
    ?? (item.mediaType === 'video' ? null : { uri: item.signedUrl, cacheKey: `${item.storage_key}:full` });
  return (
    <View
      style={[styles.print, {
        width: w, height: h, padding: border,
        left: left + x * scale - w / 2,
        top: top + (y - AREA_TOP) * scale - h / 2,
        transform: [{ rotate: `${deg}deg` }],
      }]}
    >
      <View style={[styles.photo, { height: w - 2 * border }]}>
        {source ? <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      </View>
    </View>
  );
}

export default function ReliveEndPage({ items, heading, line, endAction, canShareStory, onEndAction, onShareStory, onReplay }: {
  items: MediaItem[];
  heading: string;
  line: string;
  endAction: MainAction | null;
  canShareStory: boolean;
  onEndAction: () => void;
  onShareStory: () => void;
  onReplay: () => void;
}) {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  // Guessed from the screen until the space left for the prints is measured.
  const [measured, setMeasured] = useState<number | null>(null);
  const areaH = measured ?? Math.max(0, window.height - insets.top - insets.bottom - 61 - 290);
  const scale = Math.min(window.width / FRAME_W, areaH / AREA_H);
  const prints = endPrints(items);
  const LeadIcon = endAction?.icon === 'camera' ? Camera : Trophy;
  return (
    <View style={[styles.page, { paddingTop: insets.top + 61, paddingBottom: Math.max(insets.bottom + 6, 16) }]}>
      <View
        style={styles.area}
        onLayout={e => setMeasured(e.nativeEvent.layout.height)}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {prints.map((item, i) => (
          <Print
            key={item.id}
            item={item}
            box={LAYOUTS[prints.length][i]}
            scale={scale}
            left={(window.width - FRAME_W * scale) / 2}
            top={(areaH - AREA_H * scale) / 2}
          />
        ))}
      </View>
      <Text style={styles.heading} maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header">
        {heading}
      </Text>
      <Text style={styles.line} maxFontSizeMultiplier={1.3} numberOfLines={2}>{line}</Text>
      <View style={styles.buttons}>
        {endAction && (
          <MainButton
            label={endAction.label}
            onPress={onEndAction}
            icon={<LeadIcon size={20} color="#0A0A0A" strokeWidth={2} />}
          />
        )}
        {canShareStory && (
          <MainButton
            label="Share to story"
            tone="secondary"
            onPress={onShareStory}
            icon={<Share size={20} color="#FFFFFF" strokeWidth={2} />}
          />
        )}
        <MainButton label="Replay" tone="plain" onPress={onReplay} icon={<Play size={18} color="#FFFFFF" />} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#0A0A0A' },
  area: { flex: 1 },
  print: {
    position: 'absolute', backgroundColor: '#FFFFFF', borderRadius: 4,
    shadowColor: '#000000', shadowOffset: { width: 0, height: 8 }, shadowRadius: 12, shadowOpacity: 0.45, elevation: 8,
  },
  photo: { overflow: 'hidden', backgroundColor: '#2A2A2A' },
  heading: { color: '#FFFFFF', fontSize: 32, fontWeight: '900', textAlign: 'center', paddingHorizontal: 16 },
  line: { color: '#A0A0A0', fontSize: 15, fontWeight: '500', textAlign: 'center', paddingHorizontal: 16, marginTop: 6 },
  buttons: { paddingHorizontal: 16, gap: 10, marginTop: 46 },
});
