// The maths behind the opening animation: its timeline as native-driver
// interpolation tables over one millisecond clock, and the C cut into short
// pieces. strokeDashoffset can't run on the native driver, so the C "draws" by
// switching those pieces on one after another.

import { OPENING } from './brandPaths';
import { OPENING_MS } from './openingState';

export type Bezier = readonly [number, number, number, number];
type Point = { x: number; y: number };
export type Cubic = readonly [Point, Point, Point, Point];

export const DRAW = { from: 151, to: 949, ease: [0.55, 0, 0.3, 1] as Bezier };
const MORPH_EASE: Bezier = [0.6, 0, 0.1, 1];
const WORD_EASE: Bezier = [0.25, 0.7, 0.2, 1];

/** CSS cubic-bezier: eased progress at linear progress `x`. */
export function bezierAt([x1, y1, x2, y2]: Bezier, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const axis = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (axis(x1, x2, mid) < x) low = mid;
    else high = mid;
  }
  return axis(y1, y2, (low + high) / 2);
}

export type Track = { inputRange: number[]; outputRange: number[] };

/** `from` until `start`, eased to `to` at `end`, then `to`. */
export function track(from: number, to: number, start: number, end: number, ease?: Bezier, samples = 48): Track {
  const inputRange = [0];
  const outputRange = [from];
  const steps = ease ? samples : 1;
  for (let i = 0; i <= steps; i++) {
    const p = i / steps;
    inputRange.push(start + (end - start) * p);
    outputRange.push(from + (to - from) * (ease ? bezierAt(ease, p) : p));
  }
  inputRange.push(OPENING_MS);
  outputRange.push(to);
  return { inputRange, outputRange };
}

/** Switches from `from` to `to` in the millisecond before `at`. */
export const step = (from: number, to: number, at: number): Track => track(from, to, at - 1, at);

/** How far the C and the reveal window start to the right of where they rest. */
export const SLIDE = 114.117;
export const C_BIG = 2.4;

export const TRACKS = {
  cOpacity: track(0, 1, 140, 160),
  /** Shared by the C and the reveal window. Times the screen's scale factor. */
  slide: track(SLIDE, 0, 1000, 1600, MORPH_EASE),
  /** Relative to the C laid out at C_BIG times its size, so it stays sharp. */
  cScale: track(1, 1 / C_BIG, 1000, 1500, MORPH_EASE),
  word: track(-OPENING.reveal.width, 0, 1200, 1900, WORD_EASE),
};

/** Where the big C is swapped for one laid out at its resting size. */
export const REST_AT = 1600;

// ── The C in pieces ────────────────────────────────────────────────────────

/** Parses "M x y C … C …", the only commands the C uses. */
export function parseCubics(d: string): Cubic[] {
  const n = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  const out: Cubic[] = [];
  let start: Point = { x: n[0], y: n[1] };
  for (let i = 2; i + 5 < n.length; i += 6) {
    const end = { x: n[i + 4], y: n[i + 5] };
    out.push([start, { x: n[i], y: n[i + 1] }, { x: n[i + 2], y: n[i + 3] }, end]);
    start = end;
  }
  return out;
}

const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** de Casteljau: the two halves of a cubic cut at `t`. */
function split([a, b, c, d]: Cubic, t: number): [Cubic, Cubic] {
  const ab = mix(a, b, t);
  const bc = mix(b, c, t);
  const cd = mix(c, d, t);
  const abc = mix(ab, bc, t);
  const bcd = mix(bc, cd, t);
  const m = mix(abc, bcd, t);
  return [[a, ab, abc, m], [m, bcd, cd, d]];
}

/** The part of a cubic between `t0` and `t1`, itself an exact cubic. */
export function slice(curve: Cubic, t0: number, t1: number): Cubic {
  const head = t1 >= 1 ? curve : split(curve, t1)[0];
  return t0 <= 0 ? head : split(head, t0 / t1)[1];
}

const LENGTH_STEPS = 400;

/** Running arc length at LENGTH_STEPS even values of t. */
function lengths(curve: Cubic): number[] {
  const out = [0];
  let last = curve[0];
  for (let i = 1; i <= LENGTH_STEPS; i++) {
    const t = i / LENGTH_STEPS;
    const p = split(curve, t)[0][3];
    out.push(out[i - 1] + Math.hypot(p.x - last.x, p.y - last.y));
    last = p;
  }
  return out;
}

/** When the drawing reaches `progress` (0..1) of the path. */
export function drawTime(progress: number): number {
  let low = 0;
  let high = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2;
    if (bezierAt(DRAW.ease, mid) < progress) low = mid;
    else high = mid;
  }
  return Math.round(DRAW.from + (DRAW.to - DRAW.from) * (progress <= 0 ? 0 : high));
}

export type Piece = {
  d: string;
  curves: Cubic[];
  /** Bounding box in points at `scale`, on whole points. */
  box: { left: number; top: number; width: number; height: number };
  /** The same box in path units, for the Svg's viewBox. */
  viewBox: string;
  /** Milliseconds on the clock at which it appears. */
  at: number;
};

const fmt = (v: number) => +v.toFixed(4);
const toPath = (curves: Cubic[]) =>
  `M${fmt(curves[0][0].x)} ${fmt(curves[0][0].y)}` +
  curves.map(([, b, c, d]) => `C${[b.x, b.y, c.x, c.y, d.x, d.y].map(fmt).join(' ')}`).join('');

/**
 * The path cut into `count` pieces of equal length. With round caps their union
 * is the same shape as the whole stroke. `scale` is points per path unit.
 */
export function cutPath(d: string, count: number, stroke: number, scale: number): Piece[] {
  const curves = parseCubics(d);
  const tables = curves.map(lengths);
  const sizes = tables.map(t => t[LENGTH_STEPS]);
  const total = sizes.reduce((a, b) => a + b, 0);

  const tAt = (i: number, length: number) => {
    const table = tables[i];
    let k = 1;
    while (k < LENGTH_STEPS && table[k] < length) k++;
    const f = (length - table[k - 1]) / (table[k] - table[k - 1] || 1);
    return Math.max(0, Math.min(1, (k - 1 + f) / LENGTH_STEPS));
  };

  return Array.from({ length: count }, (_, n) => {
    const from = (total * n) / count;
    const to = (total * (n + 1)) / count;
    const parts: Cubic[] = [];
    let start = 0;
    curves.forEach((curve, i) => {
      const a = Math.max(from, start);
      const b = Math.min(to, start + sizes[i]);
      if (b - a > 1e-6) parts.push(slice(curve, tAt(i, a - start), tAt(i, b - start)));
      start += sizes[i];
    });

    // The control points contain the curve; add half the stroke and a margin.
    const points = parts.flat();
    const pad = (stroke / 2) * scale + 1;
    const left = Math.floor(Math.min(...points.map(p => p.x)) * scale - pad);
    const top = Math.floor(Math.min(...points.map(p => p.y)) * scale - pad);
    const width = Math.ceil(Math.max(...points.map(p => p.x)) * scale + pad) - left;
    const height = Math.ceil(Math.max(...points.map(p => p.y)) * scale + pad) - top;

    return {
      d: toPath(parts),
      curves: parts,
      box: { left, top, width, height },
      viewBox: [left, top, width, height].map(v => fmt(v / scale)).join(' '),
      // The first starts with the drawing; the rest at their middle.
      at: n === 0 ? DRAW.from : drawTime((n + 0.5) / count),
    };
  });
}

export const PIECE_COUNT = 48;
