import React from 'react';
import { Dimensions, FlatList, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import ScriptTitle, { SCRIPT_BAR } from '../brand/ScriptTitle';
import { Play } from './CapsuleIcons';
import { SheetClose } from './Sheet';
import { galleryItemLayout } from '../../lib/galleryLayout';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import type { MediaItem } from './MediaViewer';

/** Every photo in a three-up grid. */
export default function MediaGalleryModal({
  visible,
  items,
  onClose,
  onSelect,
  children,
}: {
  visible: boolean;
  items: MediaItem[];
  onClose: () => void;
  onSelect: (index: number) => void;
  // The viewer, when opened from this gallery. Rendered INSIDE this Modal so
  // iOS presents it from the gallery's view controller — see the parent.
  children?: React.ReactNode;
}) {
  const thumbSize = (Dimensions.get('window').width - 4) / 3;

  return (
    <Modal testID="media-gallery" visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider>
      <SafeAreaView style={gal.container}>
        <View style={gal.header}>
          <ScriptTitle text="All memories" height={SCRIPT_BAR} />
          <Text style={gal.count} maxFontSizeMultiplier={MAX_FONT_SCALE}>{items.length}</Text>
          <View style={{ flex: 1 }} />
          <SheetClose onPress={onClose} />
        </View>
        <FlatList
          data={items}
          numColumns={3}
          keyExtractor={item => item.id}
          initialNumToRender={15}
          maxToRenderPerBatch={12}
          windowSize={5}
          getItemLayout={(_, index) => galleryItemLayout(thumbSize, index)}
          renderItem={({ item, index }) => (
            <TouchableOpacity
              testID={`gallery-thumb-${index}`}
              style={[gal.thumb, { width: thumbSize, height: thumbSize }]}
              onPress={() => onSelect(index)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`${item.mediaType === 'video' ? 'Video' : 'Photo'} ${index + 1} of ${items.length}`}
            >
              {(item.mediaType === 'photo' || item.thumbnailUri) && (
                <Image
                  source={{
                    uri: item.mediaType === 'video' ? item.thumbnailUri : (item.thumbSignedUrl ?? item.signedUrl),
                    // Stable cacheKey — same rationale as the viewer above. Suffix tracks
                    // which bytes are actually loading: `:thumb` when a thumbnail-res URL
                    // is available, `:full` when falling back to the full-res signedUrl
                    // (matches the viewer's `:full` key so that fallback case is a real
                    // cache hit instead of a fresh download). Never bare `storage_key` —
                    // that would collide with whichever resolution loads first.
                    cacheKey: item.mediaType === 'video' ? undefined : `${item.storage_key}:${item.thumbSignedUrl ? 'thumb' : 'full'}`,
                  }}
                  recyclingKey={item.id}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  transition={150}
                />
              )}
              {item.mediaType === 'video' && (
                <View style={gal.playOverlay}>
                  <Play size={20} color="#FFFFFF" />
                </View>
              )}
            </TouchableOpacity>
          )}
          ItemSeparatorComponent={() => <View style={{ height: 2 }} />}
          columnWrapperStyle={{ gap: 2 }}
        />
      </SafeAreaView>
      </SafeAreaProvider>
      {children}
    </Modal>
  );
}

const gal = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 8,
  },
  count: { fontSize: 15, color: '#888888', fontWeight: '600' },
  thumb: { overflow: 'hidden', backgroundColor: '#1A1A1A' },
  playOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
});
