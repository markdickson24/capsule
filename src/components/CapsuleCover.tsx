import React, { useState } from 'react';
import { StyleSheet, View, StyleProp, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { paletteFor } from '../lib/homeCapsules';

/** A capsule's picture: its cover when there is one, else its gradient. */
export default function CapsuleCover({
  capsuleId, cover, palette = 'tile', scrim = false, transition = 220, style, children,
}: {
  capsuleId: string;
  cover?: { url: string; cacheKey?: string } | null;
  palette?: 'tile' | 'hero';
  /** Darkens the photo so what sits on it stays readable. */
  scrim?: boolean;
  transition?: number;
  /** Size and radius. */
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const photo = cover && cover.url !== failedUrl ? cover : null;

  return (
    <LinearGradient
      colors={paletteFor(capsuleId)[palette]}
      start={{ x: 0.2, y: 0.1 }}
      end={{ x: 0.8, y: 0.9 }}
      style={[styles.base, style]}
    >
      {photo ? (
        <Image
          source={{ uri: photo.url, cacheKey: photo.cacheKey }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={transition}
          recyclingKey={photo.cacheKey}
          accessible={false}
          onError={() => setFailedUrl(photo.url)}
          onLoad={() => setFailedUrl(null)}
        />
      ) : null}
      {scrim && photo ? <View testID="capsule-cover-scrim" style={styles.scrim} /> : null}
      {children}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  base: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)' },
});
