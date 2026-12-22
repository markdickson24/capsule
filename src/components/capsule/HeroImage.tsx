import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { HERO_FADE } from '../../lib/capsuleHero';

export type CapsuleLook = {
  colors: readonly [string, string, ...string[]];
  icon: 'lock' | 'together' | 'opened';
  cover?: { url: string; cacheKey?: string } | null;
};

/**
 * The full-bleed top of a capsule: its photo, or its colours, under the fade.
 * Drawn by the screen AND by CapsuleMorph, which must match it pixel for pixel.
 */
export default function HeroImage({ look, width, height, fade = true, transition = 0, onReady }: {
  look: CapsuleLook;
  width: number;
  height: number;
  fade?: boolean;
  /** Crossfade when the photo changes in place (the reveal). 0 under the morph. */
  transition?: number;
  onReady?: () => void;
}) {
  return (
    <View style={{ width, height, overflow: 'hidden', backgroundColor: '#0A0A0A' }}>
      <LinearGradient colors={look.colors} start={{ x: 0.2, y: 0.1 }} end={{ x: 0.8, y: 0.9 }} style={StyleSheet.absoluteFill} />
      {look.cover ? (
        <Image
          source={{ uri: look.cover.url, cacheKey: look.cover.cacheKey }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={transition}
          onDisplay={onReady}
          onError={onReady}
        />
      ) : null}
      {fade ? <LinearGradient colors={HERO_FADE.colors} locations={HERO_FADE.locations} style={StyleSheet.absoluteFill} /> : null}
    </View>
  );
}
