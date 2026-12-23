import React, { useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import PressableScale from '../PressableScale';
import CapsuleCover from '../CapsuleCover';
import type { MorphOrigin } from '../CapsuleMorph';
import { Lock } from '../capsule/CapsuleIcons';
import { paletteFor } from '../../lib/homeCapsules';
import { isSealed, tileSub, type CapsuleTiming } from '../../lib/publicProfile';

export const TILE_HEIGHT = 216;

/** A shared capsule in the profile's two-column grid. */
export default function CapsuleCoverCard({ capsule, cover, width, now, onPress }: {
  capsule: CapsuleTiming & { title: string };
  cover: MorphOrigin['cover'];
  width: number;
  now: number;
  onPress: (capsuleId: string, origin: MorphOrigin) => void;
}) {
  const tile = useRef<any>(null);
  const shown = useRef(new Animated.Value(1)).current;
  const sealed = isSealed(capsule);
  const sub = tileSub(capsule, now);

  const fade = (
    <LinearGradient
      colors={['rgba(10,10,10,0)', 'rgba(10,10,10,0.92)']}
      locations={[0.45, 1]}
      style={StyleSheet.absoluteFill}
    />
  );
  const words = (
    <>
      {sealed && (
        <View style={styles.chip}>
          <Lock size={14} color="#FFFFFF" />
          <Text style={styles.chipText} maxFontSizeMultiplier={1.3}>Sealed</Text>
        </View>
      )}
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.3}>{capsule.title}</Text>
        <Text style={styles.sub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3}>{sub}</Text>
      </View>
    </>
  );

  return (
    <PressableScale
      ref={tile}
      shown={shown}
      style={{ width, height: TILE_HEIGHT }}
      scaleTo={0.97}
      // The capsule's screen grows out of the tile.
      onPress={() => onPress(capsule.id, {
        node: tile.current, radius: 20, colors: paletteFor(capsule.id).hero, cover, shown, pushed: true,
        icon: !sealed ? 'opened' : capsule.unlock_mode === 'proximity' ? 'together' : 'lock',
        veil: fade,
        face: <View style={StyleSheet.absoluteFill}>{words}</View>,
      })}
      accessibilityRole="button"
      accessibilityLabel={[capsule.title, sealed ? 'Sealed' : null, sub].filter(Boolean).join(', ')}
    >
      <CapsuleCover capsuleId={capsule.id} cover={cover} palette="hero" style={styles.cover}>
        {fade}
        {words}
      </CapsuleCover>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  cover: { flex: 1, alignSelf: 'stretch', borderRadius: 20 },
  chip: {
    position: 'absolute', top: 10, left: 10, flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 8, paddingVertical: 6, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.6)',
  },
  chipText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  text: { position: 'absolute', left: 12, right: 12, bottom: 12, gap: 2 },
  title: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  sub: { fontSize: 12, fontWeight: '500', color: 'rgba(255,255,255,0.8)' },
});
