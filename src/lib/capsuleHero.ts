// Geometry of the capsule screen's full-bleed top, shared by the screen, its
// loading skeleton and CapsuleMorph (which lands on it). Pure: no react-native.
//
// Figma C1/C2 is 393x852 with a 54pt status bar. Everything hangs off the
// safe-area top, so on that device these return Figma's own y values.

/** Figma's status bar height, the zero point for every value below. */
const FIGMA_TOP = 54;

/** Height of the photo, from the very top of the screen (Figma 500). */
export const heroHeight = (insetTop: number) => insetTop + (500 - FIGMA_TOP);
/** Top of the round buttons (Figma 58). */
export const heroButtonsTop = (insetTop: number) => insetTop + (58 - FIGMA_TOP);
/** Top of the stats row (Figma 414). The locked block / opened title ends above it. */
export const heroStatsTop = (insetTop: number) => insetTop + (414 - FIGMA_TOP);

/** Hero fade, both states (Figma 13:355). */
export const HERO_FADE = {
  colors: ['rgba(0,0,0,0.35)', 'rgba(0,0,0,0)', 'rgba(10,10,10,0.2)', '#0A0A0A'],
  locations: [0, 0.25, 0.55, 0.82],
} as const;
/** Extra fade over the lower 260pt while locked (Figma 13:457). */
export const HERO_LOCKED_FADE = {
  height: 260,
  colors: ['rgba(10,10,10,0)', 'rgba(10,10,10,0.6)', '#0A0A0A'],
  locations: [0, 0.45, 1],
} as const;
