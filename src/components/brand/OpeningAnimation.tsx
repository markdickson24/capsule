import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Svg, { Path } from 'react-native-svg';
import { BRAND_CORAL, OPENING } from '../../lib/brandPaths';
import { FADE_MS, FAILSAFE_MS, OPENING_MS, REDUCED_HOLD_MS, openingState, shouldDismiss } from '../../lib/openingState';
import { C_BIG, DRAW, PIECE_COUNT, REST_AT, TRACKS, Track, cutPath, step } from '../../lib/openingFrames';

// The cold-start animation: the C draws itself, moves left and "apsule" slides
// out from behind it. It is an overlay over the navigator, which mounts and
// loads underneath. Everything moves on the native driver from one clock, so a
// busy JS thread at startup can't make it stutter.

const { group, gap, c, reveal, apsule, frame } = OPENING;
const ROUND = { strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const PIECES = cutPath(c.path, PIECE_COUNT, c.stroke, C_BIG);
/** How long to wait to hear whether Reduce Motion is on before moving. */
const MOTION_ANSWER_MS = 200;
const NATIVE = Platform.OS !== 'web';

const at = (clock: Animated.Value, t: Track, factor = 1) =>
  clock.interpolate({
    inputRange: t.inputRange,
    outputRange: factor === 1 ? t.outputRange : t.outputRange.map(v => v * factor),
    extrapolate: 'clamp',
  });

/** The background-coloured shape that hides "apsule" behind the C. */
function Gap({ s }: { s: number }) {
  return (
    <Svg
      width={gap.width * s}
      height={gap.height * s}
      viewBox={`0 0 ${gap.width} ${gap.height}`}
      style={{ position: 'absolute', left: gap.x * s, top: gap.y * s, overflow: 'visible' }}
    >
      <Path d={gap.path} fill={BRAND_CORAL} stroke={BRAND_CORAL} strokeWidth={gap.stroke} {...ROUND} />
    </Svg>
  );
}

function WholeC({ s }: { s: number }) {
  return (
    <Svg
      width={c.width * s}
      height={c.height * s}
      viewBox={`0 0 ${c.width} ${c.height}`}
      style={{ position: 'absolute', left: c.x * s, top: c.y * s }}
    >
      <Path d={c.path} fill="none" stroke="#FFFFFF" strokeWidth={c.stroke} {...ROUND} />
    </Svg>
  );
}

const Scene = React.memo(function Scene({
  clock,
  width,
  height,
}: {
  clock: Animated.Value;
  width: number;
  height: number;
}) {
  // True size; only a very narrow screen scales the whole composition down.
  const k = Math.min(1, width / 336);
  const x = (fx: number) => width / 2 + (fx - frame.width / 2) * k;
  const y = (fy: number) => height / 2 + (fy - frame.height / 2) * k;

  const tracks = useMemo(() => {
    const slide = at(clock, TRACKS.slide, k);
    return {
      slide,
      scale: at(clock, TRACKS.cScale),
      word: at(clock, TRACKS.word, k),
      big: at(clock, step(1, 0, REST_AT)),
      rest: at(clock, step(0, 1, REST_AT)),
      cOpacity: at(clock, TRACKS.cOpacity),
      // The finished stroke replaces its pieces, whose overlaps would look heavier.
      whole: at(clock, step(0, 1, DRAW.to + 1)),
      pieces: at(clock, step(1, 0, DRAW.to + 1)),
      appear: PIECES.map(p => at(clock, step(0, 1, p.at))),
    };
  }, [clock, k]);

  const s = k * C_BIG;
  // Points in the big layer per point the pieces were cut at.
  const u = k;
  const cx = x(group.x + group.width / 2);
  const cy = y(group.y + group.height / 2);

  return (
    <>
      <Animated.View
        style={{
          position: 'absolute',
          left: x(reveal.x),
          top: y(reveal.y),
          width: reveal.width * k,
          height: reveal.height * k,
          overflow: 'hidden',
          transform: [{ translateX: tracks.slide }],
        }}
      >
        <Animated.View style={{ transform: [{ translateX: tracks.word }] }}>
          <Svg width={reveal.width * k} height={reveal.height * k} viewBox={`0 0 ${reveal.width} ${reveal.height}`}>
            {apsule.paths.map(d => (
              <Path key={d} d={d} fill="none" stroke="#FFFFFF" strokeWidth={apsule.stroke} {...ROUND} />
            ))}
          </Svg>
        </Animated.View>
      </Animated.View>

      {/* The C laid out large, so it is sharp while large. */}
      <Animated.View
        style={{
          position: 'absolute',
          left: cx - (group.width * s) / 2,
          top: cy - (group.height * s) / 2,
          width: group.width * s,
          height: group.height * s,
          opacity: tracks.big,
          transform: [{ translateX: tracks.slide }, { scale: tracks.scale }],
        }}
      >
        <Gap s={s} />
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: tracks.cOpacity }]}>
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: tracks.pieces }]}>
            {PIECES.map((p, i) => (
              <Animated.View
                key={i}
                style={{
                  position: 'absolute',
                  left: c.x * s + p.box.left * u,
                  top: c.y * s + p.box.top * u,
                  width: p.box.width * u,
                  height: p.box.height * u,
                  opacity: tracks.appear[i],
                }}
              >
                <Svg width={p.box.width * u} height={p.box.height * u} viewBox={p.viewBox}>
                  <Path d={p.d} fill="none" stroke="#FFFFFF" strokeWidth={c.stroke} {...ROUND} />
                </Svg>
              </Animated.View>
            ))}
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: tracks.whole }]}>
            <WholeC s={s} />
          </Animated.View>
        </Animated.View>
      </Animated.View>

      {/* The same C at its resting size, matching the static wordmark. */}
      <Animated.View
        style={{
          position: 'absolute',
          left: x(group.x),
          top: y(group.y),
          width: group.width * k,
          height: group.height * k,
          opacity: tracks.rest,
        }}
      >
        <Gap s={k} />
        <WholeC s={k} />
      </Animated.View>
    </>
  );
});

function Opening() {
  const { width, height } = useWindowDimensions();
  const clock = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const [finished, setFinished] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [ready, setReady] = useState(openingState.isReady);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    openingState.begin();
    const off = openingState.subscribe(() => setReady(openingState.isReady()));
    setReady(openingState.isReady());
    const failsafe = setTimeout(() => setTimedOut(true), FAILSAFE_MS);
    return () => { off(); clearTimeout(failsafe); };
  }, []);

  useEffect(() => {
    let live = true;
    let started = false;
    let hold: ReturnType<typeof setTimeout> | undefined;
    let running: Animated.CompositeAnimation | undefined;

    function start(still: boolean) {
      if (!live || started) return;
      started = true;
      if (still) {
        clock.setValue(OPENING_MS);
        hold = setTimeout(() => setFinished(true), REDUCED_HOLD_MS);
        return;
      }
      running = Animated.timing(clock, {
        toValue: OPENING_MS,
        duration: OPENING_MS,
        easing: Easing.linear,
        useNativeDriver: NATIVE,
        // Must not delay the screens underneath that wait for interactions.
        isInteraction: false,
      });
      running.start(({ finished: done }) => { if (done && live) setFinished(true); });
    }

    const noAnswer = setTimeout(() => start(false), MOTION_ANSWER_MS);
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.())
      .then(on => start(!!on))
      .catch(() => start(false));

    return () => {
      live = false;
      clearTimeout(noAnswer);
      if (hold) clearTimeout(hold);
      running?.stop();
    };
  }, [clock]);

  useEffect(() => {
    if (!leaving && shouldDismiss({ finished, ready, timedOut })) setLeaving(true);
  }, [finished, ready, timedOut, leaving]);

  useEffect(() => {
    if (!leaving) return;
    let live = true;
    const end = () => {
      if (!live) return;
      live = false;
      openingState.finish();
      setGone(true);
    };
    Animated.timing(fade, { toValue: 0, duration: FADE_MS, useNativeDriver: NATIVE, isInteraction: false }).start(end);
    // In case the animation never reports back.
    const backstop = setTimeout(end, FADE_MS * 2);
    return () => { live = false; clearTimeout(backstop); };
  }, [leaving, fade]);

  if (gone) return null;

  return (
    <Animated.View
      testID="opening-animation"
      style={[styles.cover, { opacity: fade }]}
      accessible
      accessibilityLabel="Capsule"
      accessibilityViewIsModal
    >
      <StatusBar style="light" />
      <View
        style={StyleSheet.absoluteFill}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Scene clock={clock} width={width} height={height} />
      </View>
    </Animated.View>
  );
}

/** Plays once per launch; renders nothing after that. */
export default function OpeningAnimation() {
  const [done] = useState(openingState.isDone);
  return done ? null : <Opening />;
}

const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: BRAND_CORAL,
    overflow: 'hidden',
    zIndex: 10000,
    elevation: 10000,
  },
});
