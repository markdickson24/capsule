import React, { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { MediaItem } from '../capsule/MediaViewer';

/** Heavy on a stored thumbnail (480px short side, drawn about 2x): no detail survives. */
const THUMB_BLUR = 50;
/** Older photos have no thumbnail, and the full image has about 4x the pixels. */
const FULL_BLUR = 150;

/**
 * The small picture of an item, under the grid's cache entry; a video's is its
 * still frame. Never keyed by a signed URL, which changes every time it is signed.
 */
export function stillSource(item: MediaItem) {
  const uri = item.mediaType === 'video' ? item.thumbnailUri : item.thumbSignedUrl;
  if (!uri) return null;
  if (item.mediaType === 'video' && !uri.startsWith('http')) return { uri };
  return { uri, cacheKey: `${item.storage_key}:thumb` };
}

const fullSource = (item: MediaItem) => ({ uri: item.signedUrl, cacheKey: `${item.storage_key}:full` });

function Video({ item, current, paused, muted }: { item: MediaItem; current: boolean; paused: boolean; muted: boolean }) {
  // Held for this slide's life: a re-signed URL would rebuild the player mid-play.
  const [url] = useState(item.signedUrl);
  // 'auto' mixes with other apps' audio unless this player is audibly playing
  // (expo-video's default, doNotMix, stops their music even when muted).
  const player = useVideoPlayer(url, p => {
    p.loop = true;
    p.muted = muted;
    p.audioMixingMode = 'auto';
  });
  const [ready, setReady] = useState(false);
  const playing = current && !paused;

  useEffect(() => { player.muted = muted; }, [player, muted]);
  useEffect(() => { if (current) player.currentTime = 0; }, [player, current]);
  useEffect(() => {
    if (!playing) { player.pause(); return; }
    player.play();
    // expo-video pauses when the app is backgrounded and doesn't start again.
    const sub = AppState.addEventListener('change', s => { if (s === 'active') player.play(); });
    return () => sub.remove();
  }, [player, playing]);

  const still = stillSource(item);
  return (
    <>
      <VideoView
        testID={`relive-video-${item.id}`}
        player={player}
        style={styles.media}
        contentFit="contain"
        nativeControls={false}
        allowsPictureInPicture={false}
        fullscreenOptions={{ enable: false }}
        allowsVideoFrameAnalysis={false}
        onFirstFrameRender={() => setReady(true)}
      />
      {!ready && still ? <Image source={still} style={styles.media} contentFit="contain" /> : null}
    </>
  );
}

/** One photo or video over its own blurred copy, shaded top and bottom for the words. */
export default function ReliveSlide({ item, current, paused, muted, player }: {
  item: MediaItem;
  current: boolean;
  paused: boolean;
  muted: boolean;
  /** Whether a video here may hold a player (viewerWindow.ts). */
  player: boolean;
}) {
  const still = stillSource(item);
  const isVideo = item.mediaType === 'video';
  const backdrop = still ?? (isVideo ? null : fullSource(item));
  return (
    <View style={styles.slide}>
      {backdrop ? (
        <Image source={backdrop} style={styles.backdrop} contentFit="cover" blurRadius={still ? THUMB_BLUR : FULL_BLUR} />
      ) : null}
      <View style={styles.dim} />
      {!isVideo ? (
        <Image
          testID={`relive-photo-${item.id}`}
          source={fullSource(item)}
          placeholder={still ?? undefined}
          placeholderContentFit="contain"
          style={styles.media}
          contentFit="contain"
          transition={150}
        />
      ) : player ? (
        <Video item={item} current={current} paused={paused} muted={muted} />
      ) : still ? (
        <Image source={still} style={styles.media} contentFit="contain" />
      ) : null}
      <LinearGradient colors={['rgba(0,0,0,0.6)', 'rgba(0,0,0,0)']} style={styles.topShade} />
      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.7)']} style={styles.bottomShade} />
    </View>
  );
}

const styles = StyleSheet.create({
  slide: { flex: 1, overflow: 'hidden', backgroundColor: '#000000' },
  backdrop: { position: 'absolute', top: -60, left: -60, right: -60, bottom: -60 },
  dim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.55)' },
  // 35 short of the bottom, so it sits a little above centre, clear of the reactions.
  media: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 35 },
  topShade: { position: 'absolute', top: 0, left: 0, right: 0, height: 160 },
  bottomShade: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 220 },
});
