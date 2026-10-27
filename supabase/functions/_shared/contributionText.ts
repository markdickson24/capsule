// Push copy for dispatch-contribution-activity. Pure — no Deno APIs — so it
// is also unit-tested under node (src/lib/contributionText.test.ts).
//
// `total` is contribution_activity_pending.photo_count, which counts every
// media item (photos AND videos — the column predates video_count);
// `videos` is the video subset.

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function split(total: number, videos: number): { photos: number; videos: number } {
  const v = Math.min(Math.max(videos || 0, 0), Math.max(total || 0, 0));
  return { photos: Math.max((total || 0) - v, 0), videos: v };
}

/** "24 photos and 33 videos", "1 video", "3 photos". */
export function contributionSummary(total: number, videos: number): string {
  const s = split(total, videos);
  const parts: string[] = [];
  if (s.photos > 0) parts.push(plural(s.photos, 'photo'));
  if (s.videos > 0) parts.push(plural(s.videos, 'video'));
  return parts.length ? parts.join(' and ') : plural(Math.max(total || 0, 0), 'photo');
}

export function contributionTitle(total: number, videos: number): string {
  const s = split(total, videos);
  if (s.videos === 0) return '📸 New photos added';
  if (s.photos === 0) return '🎬 New videos added';
  return '📸 New photos and videos';
}
