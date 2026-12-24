// Which media-viewer slides are mounted, and which may hold a live video player.
//
// The viewer lays capsule items side by side and slides the row with
// translateX. A dorm week has thousands of items, so only the slides near the
// current one are mounted: each mounted photo loads its full-size image.
//
// Each mounted video slide with a player owns an expo-video player, and
// creating one runs AVURLAsset's init synchronously on the main thread (an XPC
// round-trip to mediaserverd). Opening the viewer on a capsule with many videos
// created all of those players at once: REACT-NATIVE-H / -K ("App hanging for
// at least 2000 ms" in VideoAsset.init / VideoPlayerItem.init), and the memory
// they hold is the likely cause of the WatchdogTermination in REACT-NATIVE-8.
//
// Only the current slide and its immediate neighbours get a player, so a swipe
// still lands on a video that has already started loading.

/** Slides on each side of the current one that are mounted at all. */
export const SLIDE_RADIUS = 2;

/** Ascending indexes of the slides near any of `centres` (-1 is no centre). */
export function mountedSlides(count: number, ...centres: number[]): number[] {
  const out = new Set<number>();
  for (const centre of centres) {
    if (centre < 0) continue;
    // The list can shrink under the index for a render.
    const at = Math.min(centre, count - 1);
    for (let i = Math.max(0, at - SLIDE_RADIUS); i <= Math.min(count - 1, at + SLIDE_RADIUS); i++) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}

/** Slides on each side of the current one that keep a live player. */
export const VIDEO_PLAYER_RADIUS = 1;

export function shouldMountVideoPlayer(index: number, currentIndex: number): boolean {
  return Math.abs(index - currentIndex) <= VIDEO_PLAYER_RADIUS;
}
