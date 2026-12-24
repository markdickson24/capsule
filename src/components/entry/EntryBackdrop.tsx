import React, { useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SAMPLE_TITLE, sampleOpensDay } from '../../lib/entrySample';
import { LockIcon } from '../OutlineIcons';
import { ENTRY_FOCUS, ENTRY_PHOTO } from './entryPhoto';

/**
 * The photo and its pill go in EntrySheet's `above`; the gradient in its `backdrop`.
 * The picture keeps one size and runs on behind the sheet, so only its position
 * changes with the sheet: the focus point of whatever shows, plus 24.
 */
export default function EntryBackdrop({ variant = 'photo' }: { variant?: 'photo' | 'gradient' }) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [roomy, setRoomy] = useState(false);
  if (variant === 'gradient') {
    return (
      <LinearGradient
        colors={['#3D6BF2', '#4B2FB3', '#1B1145']}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    );
  }
  const tall = Math.round(height * 0.8);
  const focus = parseFloat(ENTRY_FOCUS.top) / 100;
  return (
    <View style={styles.fill} onLayout={e => setRoomy(e.nativeEvent.layout.height - insets.top >= 150)}>
      <View style={[styles.photo, { top: ENTRY_FOCUS.top, marginTop: -focus * (tall - 24), height: tall }]}>
        <Image source={ENTRY_PHOTO} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={ENTRY_FOCUS} />
        <View style={styles.dim} />
        {/* No hard edge if the sheet is ever lower than the picture reaches. */}
        <LinearGradient colors={['rgba(10,10,10,0)', '#0A0A0A']} style={styles.foot} />
      </View>
      {roomy && (
        <View style={styles.pill}>
          <LockIcon size={14} color="#FFFFFF" />
          <Text style={styles.pillText} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {SAMPLE_TITLE} · opens {sampleOpensDay(new Date())}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  photo: { position: 'absolute', left: 0, right: 0 },
  dim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)' },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 80 },
  // 40 above the sheet's top.
  pill: {
    position: 'absolute', left: 16, bottom: 12, height: 28, flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, borderRadius: 100, backgroundColor: 'rgba(0,0,0,0.45)',
  },
  pillText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
});
