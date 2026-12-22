// The geometry of CapsuleMorph: a card's rect grows into the capsule screen's
// hero. Pure: no react-native. Everything is expressed as translate / uniform
// scale values, so it can run on the native driver.
//
// The visible window is four nested rounded boxes of fixed size, each giving one
// corner and moved only by translation, so corners never stretch. The picture
// inside is scaled by one factor for both axes, so it uncrops instead of
// stretching.

export type Rect = { x: number; y: number; width: number; height: number };

/**
 * Progress points the clip tracks are sampled at. Up to the middle one the
 * window goes straight from the card to the hero; after it the window also
 * overshoots the picture by one radius, which squares the picture's corners.
 */
export const STOPS = [0, 0.7, 1];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clampRadius = (card: Rect, radius: number) => Math.min(radius, card.width / 2, card.height / 2);

/** The window's rect at progress `t`. */
export function windowAt(card: Rect, hero: Rect, radius: number, t: number): Rect {
  const out = clampRadius(card, radius) * Math.max(0, Math.min(1, (t - STOPS[1]) / (1 - STOPS[1])));
  const left = lerp(card.x, hero.x, t) - out;
  const top = lerp(card.y, hero.y, t) - out;
  const right = lerp(card.x + card.width, hero.x + hero.width, t) + out;
  const bottom = lerp(card.y + card.height, hero.y + hero.height, t) + out;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Where the hero-sized picture starts: centred on the card and just covering it.
 * It ends untransformed (dx 0, dy 0, scale 1).
 */
export function pictureStart(card: Rect, hero: Rect) {
  return {
    dx: card.x + card.width / 2 - (hero.x + hero.width / 2),
    dy: card.y + card.height / 2 - (hero.y + hero.height / 2),
    scale: Math.max(card.width / hero.width, card.height / hero.height),
  };
}

type Track = { x: number[]; y: number[] };

/**
 * Translations, one per frame, for boxes a > b > c > d (each relative to its
 * parent) so that together they show the frame's window, plus `content`, which
 * puts d's child back in the coordinates the frames are in.
 */
export function boxTracks(frames: Rect[], boxWidth: number, boxHeight: number) {
  const track = (x: (w: Rect) => number, y: (w: Rect) => number): Track =>
    ({ x: frames.map(x), y: frames.map(y) });
  // Where the box with its right or bottom edge on the window's starts.
  const farX = (w: Rect) => w.x + w.width - boxWidth;
  const farY = (w: Rect) => w.y + w.height - boxHeight;
  return {
    a: track(w => w.x, w => w.y),                              // top left
    b: track(w => farX(w) - w.x, () => 0),                     // top right
    c: track(w => w.x - farX(w), w => farY(w) - w.y),          // bottom left
    d: track(w => farX(w) - w.x, () => 0),                     // bottom right
    content: track(w => -farX(w), w => -farY(w)),
  };
}

/** The capsule morph's window, sampled at STOPS. */
export function clipTracks(card: Rect, hero: Rect, radius: number) {
  const r = clampRadius(card, radius);
  const boxWidth = Math.max(card.width, hero.width + 2 * r);
  const boxHeight = Math.max(card.height, hero.height + 2 * r);
  const frames = STOPS.map(t => windowAt(card, hero, radius, t));
  return { radius: r, boxWidth, boxHeight, ...boxTracks(frames, boxWidth, boxHeight) };
}

/**
 * A card's rect with the page at its natural size. `page` is the page's own
 * measured rect: React Native can still report the stepped-back scale after the
 * page has returned, for it and everything in it alike.
 */
export function unscaled(card: Rect, page: Rect, width: number): Rect {
  const s = width / page.width;
  return { x: (card.x - page.x) * s, y: (card.y - page.y) * s, width: card.width * s, height: card.height * s };
}

/** Is there a card here to shrink back into? False once it has scrolled away. */
export function onScreen(rect: Rect, width: number, height: number): boolean {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  return cx > 0 && cx < width && cy > 0 && cy < height;
}
