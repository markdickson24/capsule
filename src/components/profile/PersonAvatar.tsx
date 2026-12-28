import React, { useState } from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { personColor } from '../../lib/personColor';
import { onAccent } from '../../lib/accentContrast';
import { transformAvatarUrl } from '../../lib/avatarUrl';

/** The one avatar: their photo, else their initial on their own colour. */
export default function PersonAvatar({ id, name, url, size, fontSize = Math.round(size * 0.4), style }: {
  id: string;
  name: string;
  url?: string | null;
  size: number;
  fontSize?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = transformAvatarUrl(url ?? null, size);
  const photo = src && src !== failedUrl ? src : null;
  const color = personColor(id);
  const round = { width: size, height: size, borderRadius: size / 2, backgroundColor: color };
  return (
    <View style={[styles.base, round, style]}>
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
        <Text style={[styles.initial, { fontSize, color: onAccent(color) }]} allowFontScaling={false}>
          {(Array.from(name.trim())[0] ?? '?').toUpperCase()}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  base: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  photo: { backgroundColor: '#1A1A1A' },
  initial: { fontWeight: '700' },
});
