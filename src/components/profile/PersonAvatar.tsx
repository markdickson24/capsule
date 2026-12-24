import React, { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { paletteFor } from '../../lib/homeCapsules';
import { transformAvatarUrl } from '../../lib/avatarUrl';

/** Someone else's picture: their photo, else their initial on their own gradient. */
export default function PersonAvatar({ id, name, url, size, fontSize }: {
  id: string;
  name: string;
  url: string | null;
  size: number;
  fontSize: number;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = transformAvatarUrl(url, size);
  const photo = src && src !== failedUrl ? src : null;
  const round = { width: size, height: size, borderRadius: size / 2 };
  return (
    <LinearGradient colors={paletteFor(id).hero} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.base, round]}>
      {photo ? (
        <Image
          source={{ uri: photo }}
          style={[StyleSheet.absoluteFill, styles.photo]}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={200}
          accessible={false}
          onError={() => setFailedUrl(photo)}
        />
      ) : (
        // Array.from keeps a leading emoji's surrogate pair together.
        <Text style={[styles.initial, { fontSize }]} allowFontScaling={false}>
          {(Array.from(name.trim())[0] ?? '?').toUpperCase()}
        </Text>
      )}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  base: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  photo: { backgroundColor: '#1A1A1A' },
  initial: { color: '#FFFFFF', fontWeight: '700' },
});
