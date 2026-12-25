import React, { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '../../context/ThemeContext';
import { haptics } from '../../lib/haptics';
import type { StoryPhoto } from '../../lib/storyShare';
import Sheet from '../capsule/Sheet';
import PressableScale from '../PressableScale';

const MAX = 4;
const GAP = 2;

/** Picks the card's photos: one tap for a single photo, numbered picks plus Done for several. */
export default function StoryPhotoPicker({ visible, multiple, photos, selected, onClose, onPick }: {
  visible: boolean;
  multiple: boolean;
  photos: StoryPhoto[];
  /** In pick order; the first is the main photo. */
  selected: string[];
  onClose: () => void;
  onPick: (ids: string[]) => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const { width } = useWindowDimensions();
  const size = Math.floor((width - 32 - GAP * 2) / 3); // the sheet pads 16 a side
  const [draft, setDraft] = useState(selected);
  // Closing without Done throws the draft away.
  useEffect(() => { if (visible) setDraft(selected); }, [visible]);

  function tap(id: string) {
    if (!multiple) { haptics.selection(); onPick([id]); return; }
    if (draft.includes(id)) { haptics.selection(); setDraft(draft.filter(x => x !== id)); return; }
    if (draft.length >= MAX) { haptics.light(); return; }
    haptics.selection();
    setDraft([...draft, id]);
  }

  return (
    <Sheet visible={visible} onClose={onClose} tall title={multiple ? `Choose up to ${MAX} photos` : 'Choose a photo'}>
      <FlatList
        style={styles.list}
        data={photos}
        extraData={draft}
        numColumns={3}
        keyExtractor={p => p.id}
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={{ gap: GAP }}
        initialNumToRender={15}
        maxToRenderPerBatch={12}
        windowSize={5}
        renderItem={({ item, index }) => {
          const order = multiple ? draft.indexOf(item.id) : -1;
          const on = multiple ? order >= 0 : selected[0] === item.id;
          return (
            <PressableScale
              style={[styles.tile, { width: size, height: size }]}
              onPress={() => tap(item.id)}
              haptic={false}
              accessibilityRole="button"
              accessibilityLabel={`Photo ${index + 1} of ${photos.length}`}
              accessibilityState={{ selected: on }}
            >
              <Image
                source={{ uri: item.thumbUrl, cacheKey: item.thumbCacheKey }}
                recyclingKey={item.id}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
              />
              {on && <View style={[StyleSheet.absoluteFill, styles.ring, { borderColor: accentColor }]} />}
              {order >= 0 && (
                <View style={[styles.badge, { backgroundColor: accentColor }]}>
                  <Text style={[styles.badgeText, { color: onAccentColor }]} maxFontSizeMultiplier={1.3}>{order + 1}</Text>
                </View>
              )}
            </PressableScale>
          );
        }}
      />
      {multiple && (
        <PressableScale
          style={[styles.done, { backgroundColor: accentColor }, draft.length < 2 && styles.off]}
          onPress={() => onPick(draft)}
          disabled={draft.length < 2}
          accessibilityRole="button"
          accessibilityLabel="Done"
        >
          <Text style={[styles.doneText, { color: onAccentColor }]} maxFontSizeMultiplier={1.3}>Done</Text>
        </PressableScale>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  tile: { overflow: 'hidden', backgroundColor: '#2A2A2A' },
  ring: { borderWidth: 3 },
  badge: {
    position: 'absolute', top: 6, right: 6, minWidth: 24, height: 24, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { fontSize: 13, fontWeight: '700' },
  done: { height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.4 },
  doneText: { fontSize: 16, fontWeight: '700' },
});
