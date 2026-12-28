// Decisions behind the camera screen: zoom stops, which capsule a shot goes to,
// the pill's wording and the recording limit.
// No react-native imports: tested by cameraControls.test.ts under plain tsx.

import { capsuleSub, type Destination, type LoadState } from './previewDestination';
import { limitsForTier, videoCapTier } from './tierLimits';

export const MAX_ZOOM = 5;

/** `min` is 0.5 with an ultra-wide lens, otherwise 1. */
export function zoomStops(min: number): number[] {
  return [0.5, 1, 2, MAX_ZOOM].filter(stop => stop >= min);
}

export function clampZoom(zoom: number, min: number): number {
  return Math.min(MAX_ZOOM, Math.max(min, zoom));
}

/** The highest stop at or below `zoom`. */
export function activeStop(zoom: number, stops: number[]): number {
  return [...stops].reverse().find(stop => stop <= zoom) ?? stops[0];
}

export function stopLabel(stop: number, zoom: number, active: boolean): string {
  // Rounds down, so 1.96 never reads "2×" while the 1× stop is lit.
  return active ? `${Math.floor(zoom * 10 + 1e-6) / 10}×` : `${stop}`;
}

/** The capsule a shot goes to; undefined lets Preview ask. */
export function cameraTarget(
  remembered: string | undefined,
  load: LoadState,
  capsules: Destination[],
  opened = false,
): string | undefined {
  // Without a list there's nothing to check the choice against, and an opened
  // capsule is never in it.
  if (load !== 'ready' || (opened && remembered)) return remembered;
  const usable = capsules.filter(c => !c.refusal);
  if (usable.some(c => c.id === remembered)) return remembered;
  return usable.length === 1 ? usable[0].id : undefined;
}

export function cameraPill(
  target: string | undefined,
  load: LoadState,
  capsules: Destination[],
  count: number | undefined,
  now: number,
  openedTitle?: string,
): { title: string; sub: string } {
  if (load === 'error') return { title: 'Couldn’t load capsules', sub: 'Tap to try again' };
  if (openedTitle !== undefined) return { title: openedTitle, sub: 'Already open' };
  const c = capsules.find(x => x.id === target);
  if (c) return { title: c.title, sub: capsuleSub(c, count, now) };
  if (load === 'ready' && capsules.length === 0) return { title: 'No capsule yet', sub: 'Make one for your shots' };
  return { title: target ? '1 capsule' : 'Pick a capsule after', sub: '' };
}

/** Seconds the ring and timer count towards. */
export function recordLimit(
  c: Destination | undefined,
  userId: string | undefined,
  isPro: boolean,
  entitlementsLoading: boolean,
): number {
  if (!c) return limitsForTier('pro').videoSeconds;
  const tier = videoCapTier(c.owner?.subscription_tier, c.owner_id === userId, isPro, entitlementsLoading);
  return limitsForTier(tier).videoSeconds;
}
