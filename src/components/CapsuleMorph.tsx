import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Dimensions, StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HERO_FADE, HERO_LOCKED_FADE, heroHeight } from '../lib/capsuleHero';
import { prefetchCapsule } from '../lib/capsuleFetch';
import { paletteFor } from '../lib/homeCapsules';
import { EASE_OUT, reduceMotion, SPRING } from '../lib/motion';
import { clipTracks, onScreen, pictureStart, Rect, STOPS, unscaled } from '../lib/morphMath';
import HeroImage, { CapsuleLook } from './capsule/HeroImage';
import { Lock, Users } from './home/HomeIcons';

// Opens a capsule like an album: the tapped card grows into the screen's
// full-bleed hero while the rest of the page fades up behind it. Back shrinks
// the hero into the card again.
//
// All of it is a decorative layer above the navigator. The real screen is
// pushed, unanimated, once the layer hides the swap, so mounting it can't stutter
// the motion and two pages are never seen through each other.

/** Passed by a capsule card when it's tapped: what it shows right now. */
export type MorphOrigin = {
  /** The view the picture grows out of. */
  node: any;
  radius: number;
  /** The colours the card paints where it has no picture. */
  colors: CapsuleLook['colors'];
  cover?: CapsuleLook['cover'];
  icon: CapsuleLook['icon'];
  /** Size of the lock or people glyph in the middle of the card, if it has one. */
  glyph?: number;
  /** The card darkens its picture. */
  scrim?: boolean;
  /** The card's opacity: hidden while its moving copy is up, so there is only ever one. */
  shown?: Animated.Value;
  /** What the card paints over its picture, when that is more than `colors` or `scrim`. */
  veil?: React.ReactNode;
  /** The card's own text and buttons, laid out at its size, so they travel with it. */
  face?: React.ReactNode;
  /** The card is on a screen of its own, not on the tab page that steps back. */
  pushed?: boolean;
};
type Origin = MorphOrigin & { capsuleId: string; from: Rect };
type Run = { origin: Origin; closing: boolean; swap: () => void; key: number };

/** Into the opening, when the page behind the picture is opaque. */
const COVERED_MS = 270;
/** Into the opening, when the spring has all but arrived. */
const SETTLED_MS = 390;
/** Close enough to its card (about a point) to hand over to it. */
const LANDED = { restDisplacementThreshold: 0.006, restSpeedThreshold: 0.1 };

/** 0 = Home in place, 1 = stepped back. */
const backdrop = new Animated.Value(0);
export const backdropRef = React.createRef<any>();
export const backdropStyle = {
  flex: 1,
  transform: [{ scale: backdrop.interpolate({ inputRange: [0, 1], outputRange: [1, 0.93] }) }],
};

type Host = {
  play: (origin: Origin, swap: () => void) => void;
  remember: (origin: Origin) => void;
  reverse: (capsuleId: string, look: CapsuleLook | null, swap: () => void) => boolean;
  arrived: () => void;
  look: (capsuleId: string) => CapsuleLook | null;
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

function measureCard({ node, pushed }: MorphOrigin, width: number): Rect | null {
  const card = measure(node);
  const page = pushed ? null : measure(backdropRef.current);
  return card && page ? unscaled(card, page, width) : card;
}

/** What the capsule screen draws for this capsule as the layer lands. */
function landing(origin: Origin): CapsuleLook {
  return { colors: paletteFor(origin.capsuleId).hero, icon: origin.icon, cover: origin.cover };
}

export const capsuleMorph = {
  /** Calls `navigate` when the screen should be pushed; `true` = without its own animation. */
  open(capsuleId: string, origin: MorphOrigin, navigate: (fromCard: boolean) => void) {
    prefetchCapsule(capsuleId);
    const from = host ? measureCard(origin, Dimensions.get('window').width) : null;
    if (!host || !from) { navigate(false); return; }
    const full = { ...origin, capsuleId, from };
    // Reduce Motion: jump straight there, with the same picture.
    if (reduceMotion()) { host.remember(full); navigate(true); return; }
    host.play(full, () => navigate(true));
  },
  /**
   * `look` is what the screen shows now: its photo can load, change or unlock
   * after the card was tapped. False when this capsule wasn't the last one opened from a card.
   */
  close(capsuleId: string, look: CapsuleLook | null, goBack: () => void): boolean {
    return !!host?.reverse(capsuleId, look, goBack);
  },
  /** The capsule screen is laid out: uncover it. */
  arrived() { host?.arrived(); },
  /** What the layer lands on, so the screen starts with the same picture. */
  look(capsuleId: string): CapsuleLook | null { return host?.look(capsuleId) ?? null; },
};

export function CapsuleMorphHost() {
  const [run, setRun] = useState<Run | null>(null);
  const running = useRef(false);
  const last = useRef<Origin | null>(null);
  const key = useRef(0);
  const uncover = useRef<(() => void) | null>(null);

  useEffect(() => {
    const start = (next: Omit<Run, 'key'>) => {
      running.current = true;
      setRun({ ...next, key: ++key.current });
    };
    host = {
      play: (origin, swap) => {
        if (running.current) return; // a double tap
        last.current = origin;
        start({ origin, closing: false, swap });
      },
      remember: origin => { last.current = origin; },
      reverse: (capsuleId, look, swap) => {
        const opened = last.current;
        if (running.current || opened?.capsuleId !== capsuleId) return false;
        const origin = look ? { ...opened, cover: look.cover, icon: look.icon === 'opened' ? look.icon : opened.icon } : opened;
        // Once the caller has turned the screen's own animation off.
        if (reduceMotion()) { setTimeout(swap, 30); return true; }
        start({ origin, closing: true, swap });
        return true;
      },
      arrived: () => uncover.current?.(),
      look: capsuleId => (last.current?.capsuleId === capsuleId ? landing(last.current) : null),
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
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const hero: Rect = { x: 0, y: 0, width: W, height: heroHeight(insets.top) };
  // Going back, the card is measured again once its page is there. Null: it has
  // scrolled away or gone, so only fade.
  const [from, setFrom] = useState<Rect | null>(origin.from);
  const shrink = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    shrink.current?.();
    shrink.current = null;
  }, [from]);
  const card = from ?? hero;
  const radius = from ? origin.radius : 0;
  const look = useMemo(() => landing(origin), [origin]);
  const t = useRef(new Animated.Value(closing ? 1 : 0)).current;
  const layer = useRef(new Animated.Value(closing ? 0 : 1)).current;
  /** The picture stays hidden until it has decoded, so it never flashes blank. */
  const ready = useRef(new Animated.Value(origin.cover ? 0 : 1)).current;
  const begin = useRef<() => void>(() => {});

  const showCard = (shown: boolean) => { origin.shown?.setValue(shown ? 1 : 0); };
  const onReady = () => {
    ready.setValue(1);
    showCard(false);
    if (closing) requestAnimationFrame(() => begin.current());
    else begin.current();
  };

  useLayoutEffect(() => {
    let live = true;
    let started = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (fn: () => void, ms: number) => { timers.push(setTimeout(() => { if (live) fn(); }, ms)); };
    const fade = (value: Animated.Value, toValue: number, duration: number, done?: () => void) =>
      Animated.timing(value, { toValue, duration, easing: EASE_OUT, useNativeDriver: true })
        .start(({ finished }) => { if (finished && live) done?.(); });
    const spring = (value: Animated.Value, toValue: number, done?: () => void) =>
      Animated.spring(value, { toValue, ...SPRING.morph, ...(done && LANDED), useNativeDriver: true })
        .start(({ finished }) => { if (finished && live) done?.(); });
    // Android's back button would leave the page under the layer.
    const back = BackHandler.addEventListener('hardwareBackPress', () => true);

    begin.current = () => {
      if (started || !live) return;
      started = true;
      if (closing) {
        // Fade the page's contents out, swap behind the layer, then shrink.
        fade(layer, 1, 170, () => {
          backdrop.setValue(1);
          run.swap();
          later(() => {
            const now = measureCard(origin, W);
            spring(backdrop, 0);
            if (!now || !onScreen(now, W, H)) {
              showCard(true);
              fade(layer, 0, 220, onDone);
              return;
            }
            // On arrival, never on a timer: the motion can start late, and the
            // picture would vanish while still on its way.
            let landed = false;
            const land = () => {
              if (landed) return;
              landed = true;
              showCard(true);
              fade(layer, 0, 160, onDone);
            };
            shrink.current = () => { spring(t, 0, land); later(land, 1500); };
            setFrom(now); // a new object, so it always renders, then shrinks
          }, 34);
        });
        return;
      }
      const openedAt = Date.now();
      spring(t, 1);
      spring(backdrop, 1);
      later(() => {
        run.swap();
        let uncovered = false;
        uncover.current = () => {
          if (uncovered) return;
          uncovered = true;
          later(() => {
            // An animation, not setValue: a value set while the page is hidden is
            // lost, and leaving without the morph (a delete) showed it still shrunk.
            Animated.timing(backdrop, { toValue: 0, duration: 1, useNativeDriver: true }).start();
            fade(layer, 0, 200, onDone);
          }, Math.max(90, openedAt + SETTLED_MS - Date.now()));
        };
        later(() => uncover.current?.(), 700); // never leave the layer up
      }, COVERED_MS);
    };

    // Opening starts now, in the frame of the tap. Going back waits, briefly,
    // for the picture, which fades in over the page.
    // Without one it still waits for the layer to be drawn: starting in the same
    // frame lost the first half of the fade.
    if (closing) later(() => begin.current(), origin.cover ? 70 : 40);
    else begin.current();
    if (!origin.cover) showCard(false);
    later(() => { ready.setValue(1); showCard(false); }, 90);

    return () => { live = false; showCard(true); back.remove(); timers.forEach(clearTimeout); uncover.current = null; };
  }, []);

  const between = (from: number, to: number) => t.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  const during = (a: number, b: number, from: number, to: number) =>
    t.interpolate({ inputRange: [a, b], outputRange: [from, to], extrapolate: 'clamp' });
  const track = (values: number[]) =>
    t.interpolate({ inputRange: STOPS, outputRange: values, extrapolate: 'clamp' });

  const clip = clipTracks(card, hero, radius);
  const pic = pictureStart(card, hero);
  const box = (at: { x: number[]; y: number[] }, children: React.ReactNode) => (
    <Animated.View
      style={{
        position: 'absolute', left: 0, top: 0, width: clip.boxWidth, height: clip.boxHeight,
        borderRadius: clip.radius, overflow: 'hidden',
        transform: [{ translateX: track(at.x) }, { translateY: track(at.y) }],
      }}
    >
      {children}
    </Animated.View>
  );
  // What the card itself paints over its picture, stretched along with the window.
  const veil = {
    position: 'absolute' as const, left: card.x, top: card.y, width: card.width, height: card.height,
    opacity: during(0.05, 0.6, 1, 0),
    transform: [
      { translateX: between(0, -pic.dx) },
      { translateY: between(0, -pic.dy) },
      { scaleX: between(1, hero.width / card.width) },
      { scaleY: between(1, hero.height / card.height) },
    ],
  };
  // Laid out at the size the card had when tapped.
  const face = origin.from;
  const Glyph = origin.icon === 'together' ? Users : Lock;

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity: layer }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: between(0, 0.6) }]} />
      <Animated.View style={[StyleSheet.absoluteFill, styles.page, { opacity: during(0.1, 0.85, 0, 1) }]} />
      <Animated.View
        style={[StyleSheet.absoluteFill, {
          // A card that stays put underneath is blended into on the way out. One
          // that hides is drawn here exactly, so there is nothing to blend.
          opacity: from && !closing && !origin.shown ? Animated.multiply(ready, during(0, 0.12, 0, 1)) : ready,
        }]}
      >
        {box(clip.a, box(clip.b, box(clip.c, box(clip.d, (
          <Animated.View
            style={{
              position: 'absolute', left: 0, top: 0, width: W, height: H,
              transform: [{ translateX: track(clip.content.x) }, { translateY: track(clip.content.y) }],
            }}
          >
            <Animated.View
              style={{
                width: hero.width, height: hero.height,
                transform: [
                  { translateX: between(pic.dx, 0) },
                  { translateY: between(pic.dy, 0) },
                  { scale: between(pic.scale, 1) },
                ],
              }}
            >
              <HeroImage look={look} width={hero.width} height={hero.height} fade={false} onReady={onReady} />
              {/* The screen's fades, brought in on the way so the card isn't darkened. */}
              <Animated.View style={[StyleSheet.absoluteFill, { opacity: during(0.15, 0.9, 0, 1) }]}>
                <LinearGradient colors={HERO_FADE.colors} locations={HERO_FADE.locations} style={StyleSheet.absoluteFill} />
                {look.icon !== 'opened' && (
                  <LinearGradient colors={HERO_LOCKED_FADE.colors} locations={HERO_LOCKED_FADE.locations} style={styles.lockedFade} />
                )}
              </Animated.View>
            </Animated.View>
            {from && !!origin.veil && <Animated.View style={veil}>{origin.veil}</Animated.View>}
            {from && !origin.veil && !origin.cover && (
              <Animated.View style={veil}>
                <LinearGradient colors={origin.colors} start={{ x: 0.2, y: 0.1 }} end={{ x: 0.8, y: 0.9 }} style={StyleSheet.absoluteFill} />
              </Animated.View>
            )}
            {from && !origin.veil && origin.cover && origin.scrim && <Animated.View style={[veil, styles.scrim]} />}
            {from && !!origin.face && (
              <Animated.View
                pointerEvents="none"
                style={{
                  position: 'absolute', width: face.width, height: face.height,
                  left: card.x + (card.width - face.width) / 2, top: card.y + (card.height - face.height) / 2,
                  opacity: during(0, 0.45, 1, 0),
                  // Grows evenly, sitting on the bottom edge like the screen's own title.
                  transform: [
                    { translateX: between(0, -pic.dx) },
                    { translateY: between(0, hero.height - (face.height * hero.width) / face.width / 2 - card.y - card.height / 2) },
                    { scale: between(card.width / face.width, hero.width / face.width) },
                  ],
                }}
              >
                {origin.face}
              </Animated.View>
            )}
            {from && !!origin.glyph && (
              <Animated.View
                style={[styles.glyph, {
                  left: card.x, top: card.y, width: card.width, height: card.height,
                  opacity: during(0, 0.25, 1, 0),
                }]}
              >
                {origin.icon === 'opened'
                  ? <Ionicons name="lock-open-outline" size={origin.glyph} color="#FFFFFF" />
                  : <Glyph size={origin.glyph} strokeWidth={2.2} />}
              </Animated.View>
            )}
          </Animated.View>
        )))))}
      </Animated.View>
      {/* Blocks a second tap while it plays. */}
      <View style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: '#000000' },
  page: { backgroundColor: '#0A0A0A' },
  lockedFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: HERO_LOCKED_FADE.height },
  scrim: { backgroundColor: 'rgba(0,0,0,0.35)' },
  glyph: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
