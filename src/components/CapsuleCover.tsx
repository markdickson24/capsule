import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Lock, Users } from './home/HomeIcons';

export type CoverLook = {
  colors: readonly [string, string, ...string[]];
  icon: 'lock' | 'together' | 'opened';
  cover?: { url: string; cacheKey?: string } | null;
};

/** The capsule screen's cover. CapsuleMorph lands on exactly this spot. */
export const COVER_SIZE = 120;
/** Same corner-to-size ratio as the 56pt tile on Home (radius 12). */
export const COVER_RADIUS = 26;
/** The top bar's height, and the gap under it. Both sit below the safe area. */
export const TOP_BAR_HEIGHT = 40;
export const COVER_GAP = 8;

/** A capsule's photo, or its colours and a lock. */
export default function CapsuleCover({ look, onReady }: { look: CoverLook; onReady?: () => void }) {
  return (
    <View style={styles.cover}>
      <LinearGradient colors={look.colors} start={{ x: 0.2, y: 0.1 }} end={{ x: 0.8, y: 0.9 }} style={styles.fill}>
        {look.icon === 'opened' ? <Ionicons name="lock-open-outline" size={43} color="#FFFFFF" />
          : look.icon === 'together' ? <Users size={43} strokeWidth={2.2} />
          : <Lock size={43} strokeWidth={2.2} />}
      </LinearGradient>
      {look.cover ? (
        <Image
          source={{ uri: look.cover.url, cacheKey: look.cover.cacheKey }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          onDisplay={onReady}
          onError={onReady}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { width: COVER_SIZE, height: COVER_SIZE, borderRadius: COVER_RADIUS, overflow: 'hidden' },
  fill: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
});
