import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../capsule/AwardsParts';
import type { AwardsMember } from '../capsule/AwardsSheet';

const MAX_FACES = 6;

export default function ReliveTitlePage({ title, waitLine, dates, cover, colors, people }: {
  title: string;
  waitLine: string;
  /** "Jul 17 to 19, 148 memories" */
  dates: string;
  cover: { url: string; cacheKey?: string } | null;
  colors: readonly [string, string, ...string[]];
  people: AwardsMember[];
}) {
  const insets = useSafeAreaInsets();
  const more = people.length - MAX_FACES;
  return (
    <View style={styles.page}>
      {cover ? (
        <Image source={{ uri: cover.url, cacheKey: cover.cacheKey }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <LinearGradient colors={colors} style={StyleSheet.absoluteFill} />
      )}
      <LinearGradient
        colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.05)', 'rgba(0,0,0,0.75)', 'rgba(0,0,0,0.9)']}
        locations={[0, 0.2, 0.45, 0.78, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={[styles.words, { bottom: insets.bottom + 66 }]}>
        <Text style={styles.wait} maxFontSizeMultiplier={1.3}>{waitLine}</Text>
        {/* No more lines than words, so a long single word shrinks instead of breaking. */}
        <Text
          style={styles.title}
          numberOfLines={Math.min(3, title.trim().split(/\s+/).length)}
          adjustsFontSizeToFit
          minimumFontScale={0.4}
          maxFontSizeMultiplier={1}
          accessibilityRole="header"
        >
          {title}
        </Text>
        <Text style={styles.dates} maxFontSizeMultiplier={1.3}>{dates}</Text>
        <View style={styles.faces}>
          {people.slice(0, MAX_FACES).map((p, i) => (
            <Avatar key={p.id} member={p} size={34} fontSize={14} style={[styles.face, i > 0 && styles.overlap]} />
          ))}
          {more > 0 && (
            <View style={[styles.face, styles.overlap, styles.more]}>
              <Text style={styles.moreText} maxFontSizeMultiplier={1}>+{more}</Text>
            </View>
          )}
        </View>
      </View>
      <Text style={[styles.start, { bottom: insets.bottom + 12 }]} maxFontSizeMultiplier={1.3}>Tap to start</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#0A0A0A' },
  words: { position: 'absolute', left: 24, right: 24, gap: 10 },
  wait: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
  // Drawn high in its line box; 4 down puts it where the design has it.
  title: { top: 4, color: '#FFFFFF', fontSize: 52, lineHeight: 54, fontWeight: '900' },
  dates: { color: 'rgba(255,255,255,0.8)', fontSize: 15, fontWeight: '500' },
  faces: { flexDirection: 'row' },
  face: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: '#0A0A0A', overflow: 'hidden' },
  overlap: { marginLeft: -8 },
  more: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#2A2A2A' },
  moreText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  start: { position: 'absolute', left: 0, right: 0, textAlign: 'center', color: 'rgba(255,255,255,0.9)', fontSize: 15, fontWeight: '600' },
});
