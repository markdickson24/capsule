import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EASE_OUT, reduceMotion, SPRING } from '../lib/motion';
import CapsuleCover, { COVER_GAP, COVER_SIZE, CoverLook, TOP_BAR_HEIGHT } from './CapsuleCover';

// Opens a capsule like an album: Home steps back and dims, one solid surface
// grows out of the tapped card, and the card's cover glides to the top of it.
// Back plays the same thing in reverse.
//
// All of it is a decorative layer above the navigator. The real screen is
// pushed, unanimated, once the surface hides the swap, so mounting it can't
// stutter the motion and two pages are never seen through each other.

type Rect = { x: number; y: number; width: number; height: number };

/** Passed by a capsule card when it's tapped. */
export type MorphOrigin = CoverLook & {
  /** What the surface grows out of. */
  node: any;
  radius: number;
  /** The small cover inside it. Without one (the hero) it appears mid-card. */
  tileNode?: any;
  /** The tile is round (the tray's rings). */
  round?: boolean;
  /** The card's own gradient (the hero): it spreads with the surface and fades. */
  cardColors?: CoverLook['colors'];
};
type Origin = Omit<MorphOrigin, 'node' | 'tileNode'> & { capsuleId: string; card: Rect; tile: Rect };
type Run = { origin: Origin; closing: boolean; swap: () => void; key: number };

/** Into the opening, when the surface covers the screen. */
const COVERED_MS = 270;

/** 0 = Home in place, 1 = stepped back. */
const backdrop = new Animated.Value(0);
export const backdropStyle = {
  flex: 1,
  transform: [{ scale: backdrop.interpolate({ inputRange: [0, 1], outputRange: [1, 0.93] }) }],
};

type Host = {
  play: (origin: Origin, swap: () => void) => void;
  reverse: (capsuleId: string, swap: () => void) => boolean;
  arrived: () => void;
  look: (capsuleId: string) => CoverLook | null;
};
let host: Host | null = null;

// Synchronous on the New Architecture.
function measure(node: any): Rect | null {
  let rect: Rect | null = null;
  node?.measureInWindow?.((x: number, y: number, width: number, height: number) => {
    if (width > 0 && height > 0) rect = { x, y, width, height };
  });
  return rect;
}

function middleOf({ x, y, width, height }: Rect): Rect {
  const size = COVER_SIZE * 0.75;
  return { x: x + (width - size) / 2, y: y + (height - size) / 2, width: size, height: size };
}

export const capsuleMorph = {
  /** Calls `navigate` when the screen should be pushed; `true` = without its own animation. */
  open(capsuleId: string, { node, tileNode, ...look }: MorphOrigin, navigate: (fromCard: boolean) => void) {
    const card = host && !reduceMotion() ? measure(node) : null;
    const tile = card && (tileNode ? measure(tileNode) : middleOf(card));
    if (!host || !card || !tile) { navigate(false); return; }
    host.play({ ...look, capsuleId, card, tile }, () => navigate(true));
  },
  /** False when this capsule wasn't the last one opened from a card. */
  close(capsuleId: string, goBack: () => void): boolean {
    return !reduceMotion() && !!host?.reverse(capsuleId, goBack);
  },
  /** The capsule screen is laid out: uncover it. */
  arrived() { host?.arrived(); },
  /** The cover the card showed, so the screen starts with the same one. */
  look(capsuleId: string): CoverLook | null { return host?.look(capsuleId) ?? null; },
};

export function CapsuleMorphHost() {
  const [run, setRun] = useState<Run | null>(null);
  const running = useRef(false);
  const last = useRef<Origin | null>(null);
  const key = useRef(0);
  const uncover = useRef<(() => void) | null>(null);

  useEffect(() => {
    const start = (origin: Origin, closing: boolean, swap: () => void) => {
      running.current = true;
      setRun({ origin, closing, swap, key: ++key.current });
    };
    host = {
      play: (origin, swap) => {
        if (running.current) return; // a double tap
        last.current = origin;
        start(origin, false, swap);
      },
      reverse: (capsuleId, swap) => {
        const origin = last.current;
        if (running.current || origin?.capsuleId !== capsuleId) return false;
        start(origin, true, swap);
        return true;
      },
      arrived: () => uncover.current?.(),
      look: capsuleId => (last.current?.capsuleId === capsuleId ? last.current : null),
    };
    return () => { host = null; backdrop.setValue(0); };
  }, []);

  if (!run) return null;
  return (
    <Layer
      key={run.key}
      run={run}
      uncover={uncover}
      onDone={() => { running.current = false; setRun(null); }}
    />
  );
}

function Layer({ run, uncover, onDone }: {
  run: Run;
  uncover: React.MutableRefObject<(() => void) | null>;
  onDone: () => void;
}) {
  const { origin, closing } = run;
  const { card, tile } = origin;
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const t = useRef(new Animated.Value(closing ? 1 : 0)).current;
  const layer = useRef(new Animated.Value(closing ? 0 : 1)).current;
  const begin = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    let live = true;
    let started = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (fn: () => void, ms: number) => { timers.push(setTimeout(() => { if (live) fn(); }, ms)); };
    const fade = (value: Animated.Value, toValue: number, duration: number, done?: () => void) =>
      Animated.timing(value, { toValue, duration, easing: EASE_OUT, useNativeDriver: true })
        .start(({ finished }) => { if (finished && live) done?.(); });
    const move = (toValue: number) => {
      for (const value of [t, backdrop]) {
        Animated.spring(value, { toValue, ...SPRING.morph, useNativeDriver: true }).start();
      }
    };

    begin.current = () => {
      if (started || !live) return;
      started = true;
      if (closing) {
        // Hide the page's contents, swap to Home behind the surface, then shrink.
        fade(layer, 1, 90, () => {
          backdrop.setValue(1);
          run.swap();
          later(() => {
            move(0);
            later(() => fade(layer, 0, 90, onDone), 430);
          }, 34);
        });
        return;
      }
      move(1);
      later(() => {
        run.swap();
        let uncovered = false;
        uncover.current = () => {
          if (uncovered) return;
          uncovered = true;
          later(() => { backdrop.stopAnimation(); backdrop.setValue(0); fade(layer, 0, 140, onDone); }, 90);
        };
        later(() => uncover.current?.(), 700); // never leave the layer up
      }, COVERED_MS);
    };
    // Wait for the photo, briefly, so the cover doesn't start out blank.
    if (origin.cover) later(() => begin.current(), 70);
    else begin.current();

    return () => { live = false; timers.forEach(clearTimeout); uncover.current = null; };
  }, []);

  const between = (from: number, to: number) => t.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  const during = (a: number, b: number, from: number, to: number) =>
    t.interpolate({ inputRange: [a, b], outputRange: [from, to], extrapolate: 'clamp' });

  // Only see-through right on top of the card. Any sooner on the way back and
  // the cover shows twice, once in flight and once on its tile.
  const surface = during(0.01, 0.07, 0, 1);
  // Lighter while it's a card, so its edge reads against the dimmed Home.
  const fill = <Animated.View style={[StyleSheet.absoluteFill, styles.lift, { opacity: during(0.2, 1, 1, 0) }]} />;
  const cx = card.x + card.width / 2;
  const cy = card.y + card.height / 2;

  let page: React.ReactNode;
  if (origin.round) {
    // A circle, big enough at full size to reach the farthest corner.
    const d = 2 * Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy));
    page = (
      <Animated.View
        style={[styles.surface, {
          left: cx - d / 2, top: cy - d / 2, width: d, height: d, borderRadius: d / 2,
          opacity: surface, transform: [{ scale: between(card.width / d, 1) }],
        }]}
      >
        {fill}
      </Animated.View>
    );
  } else {
    // Scaling a wide row to a full screen would stretch its corners into ovals.
    // Two nested clips slide the top and bottom edges apart instead.
    const r = origin.radius;
    page = (
      <Animated.View
        style={{
          position: 'absolute', left: 0, top: 0, width: W, height: H * 1.2, overflow: 'hidden',
          borderTopLeftRadius: r, borderTopRightRadius: r, opacity: surface,
          transform: [
            { translateX: between(cx - W / 2, 0) },
            { translateY: between(card.y, 0) },
            { scaleX: between(card.width / W, 1) },
          ],
        }}
      >
        <Animated.View
          style={[styles.surface, {
            width: W, height: H, borderBottomLeftRadius: r, borderBottomRightRadius: r,
            transform: [{ translateY: between(card.height - H, 0) }],
          }]}
        >
          {fill}
          {origin.cardColors && (
            // Stretched to span exactly the part of the surface that shows.
            <Animated.View
              style={[StyleSheet.absoluteFill, {
                opacity: during(0.05, 0.7, 1, 0),
                transform: [
                  { translateY: between((H - card.height) / 2, 0) },
                  { scaleY: between(card.height / H, 1) },
                ],
              }]}
            >
              <LinearGradient colors={origin.cardColors} start={{ x: 0.19, y: -0.11 }} end={{ x: 0.81, y: 1.11 }} style={StyleSheet.absoluteFill} />
            </Animated.View>
          )}
        </Animated.View>
      </Animated.View>
    );
  }

  // The cover sits at its final place and size; `t` = 0 puts it over the tile.
  const slot = { x: W / 2, y: insets.top + TOP_BAR_HEIGHT + COVER_GAP + COVER_SIZE / 2 };
  const from = { x: tile.x + tile.width / 2, y: tile.y + tile.height / 2 };

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity: layer }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: between(0, 0.6) }]} />
      {page}
      <Animated.View
        style={[styles.cover, {
          left: slot.x - COVER_SIZE / 2, top: slot.y - COVER_SIZE / 2,
          transform: [
            { translateX: between(from.x - slot.x, 0) },
            { translateY: between(from.y - slot.y, 0) },
            { scaleX: between(tile.width / COVER_SIZE, 1) },
            { scaleY: between(tile.height / COVER_SIZE, 1) },
          ],
        }]}
      >
        {/* A round tile's square corners come in on the way. */}
        <Animated.View style={{ opacity: origin.round ? during(0.3, 0.9, 0, 1) : origin.cardColors ? during(0.08, 0.4, 0, 1) : 1 }}>
          <CapsuleCover look={origin} onReady={() => begin.current()} />
        </Animated.View>
        {origin.round && (
          // Stays on while the corners come in.
          <View style={[StyleSheet.absoluteFill, { overflow: 'hidden', borderRadius: COVER_SIZE / 2 }]}>
            <CapsuleCover look={origin} />
          </View>
        )}
      </Animated.View>
      {/* Blocks a second tap while it plays. */}
      <View style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: '#000000' },
  surface: { position: 'absolute', overflow: 'hidden', backgroundColor: '#0A0A0A' },
  lift: { backgroundColor: '#1A1A1A' },
  cover: { position: 'absolute', width: COVER_SIZE, height: COVER_SIZE },
});
