import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { boxTracks, onScreen, Rect } from '../../lib/morphMath';
import { EASE_OUT, reduceMotion, SPRING } from '../../lib/motion';

export type Step = 'moment' | 'details' | 'people';

const STEPS: Step[] = ['moment', 'details', 'people'];
const SLIDE = 28;
const RISE = 16;
/** The corners and fills of the two cards, as MomentStep and PreviewCard draw them. */
const CARD = { radius: 18, color: '#1A1A1A' };
const PREVIEW = { radius: 26, color: '#161616' };

type Morph = { card: Rect; preview: Rect; forward: boolean; key: number };

// Synchronous on the New Architecture.
function measure(node: any): Rect | null {
  let rect: Rect | null = null;
  node?.measureInWindow?.((x: number, y: number, width: number, height: number) => {
    if (width > 0 && height > 0) rect = { x, y, width, height };
  });
  return rect;
}

const pane = (opacity: number) => ({
  opacity: new Animated.Value(opacity),
  x: new Animated.Value(0),
  y: new Animated.Value(0),
});

/**
 * The create flow's step changes. A step stays mounted once visited, so its
 * scroll position and typing survive. Between Moment and Details a copy of the
 * picked card grows into the preview card (and back again).
 */
export default function StepTransition({ step, render, cardNode, previewNode, renderCard, renderPreview }: {
  step: Step;
  /** `lifted`: the copy is up, so the step hides its own card. */
  render: (step: Step, lifted: boolean) => React.ReactNode;
  cardNode: () => any;
  previewNode: () => any;
  renderCard: (rect: Rect) => React.ReactNode;
  renderPreview: () => React.ReactNode;
}) {
  const panes = useRef({ moment: pane(step === 'moment' ? 1 : 0), details: pane(step === 'details' ? 1 : 0), people: pane(step === 'people' ? 1 : 0) }).current;
  const visited = useRef(new Set<Step>()).current;
  visited.add(step);
  const shown = useRef(step);
  const running = useRef<Animated.CompositeAnimation | null>(null);
  const frame = useRef(0);
  const stage = useRef<View>(null);
  const runs = useRef(0);
  const [morph, setMorph] = useState<Morph | null>(null);

  useLayoutEffect(() => {
    const from = shown.current;
    if (from === step) return;
    shown.current = step;
    const interrupted = running.current !== null;
    cancelAnimationFrame(frame.current);
    running.current?.stop();
    running.current = null;

    const out = panes[from];
    const into = panes[step];
    // A step left half way by an earlier change.
    for (const s of STEPS) if (s !== from && s !== step) panes[s].opacity.setValue(0);
    for (const s of STEPS) { panes[s].x.setValue(0); panes[s].y.setValue(0); }

    const fade = (value: Animated.Value, toValue: number, duration: number, delay = 0) =>
      Animated.timing(value, { toValue, duration, delay, easing: EASE_OUT, useNativeDriver: true });
    const spring = (value: Animated.Value, toValue: number) =>
      Animated.spring(value, { toValue, ...SPRING.enter, useNativeDriver: true });

    let next: Morph | null = null;
    let parts: Animated.CompositeAnimation[];
    if (reduceMotion()) {
      parts = [fade(out.opacity, 0, 200), fade(into.opacity, 1, 200)];
    } else if (from === 'people' || step === 'people') {
      const way = STEPS.indexOf(step) > STEPS.indexOf(from) ? 1 : -1;
      into.x.setValue(SLIDE * way);
      parts = [fade(out.opacity, 0, 140), spring(out.x, -SLIDE * way), fade(into.opacity, 1, 220, 60), spring(into.x, 0)];
    } else {
      const forward = step === 'details';
      // Mid-change nothing is where it will measure: crossfade instead.
      const card = interrupted ? null : measure(cardNode());
      const preview = interrupted ? null : measure(previewNode());
      const area = interrupted ? null : measure(stage.current);
      parts = [fade(out.opacity, 0, 140), fade(into.opacity, 1, 220, 130)];
      if (card && preview && area) {
        const local = (r: Rect): Rect => ({ ...r, x: r.x - area.x, y: r.y - area.y });
        const a = local(card);
        const b = local(preview);
        if (onScreen(a, area.width, area.height) && onScreen(b, area.width, area.height)) {
          next = { card: a, preview: b, forward, key: ++runs.current };
          // Details rises into place going on, and sinks away going back.
          if (forward) { into.y.setValue(RISE); parts.push(spring(into.y, 0)); }
          else parts.push(spring(out.y, RISE));
        }
      }
    }
    setMorph(next);

    const all = Animated.parallel(parts);
    running.current = all;
    // Next frame: started now, it runs ahead of the views this render adds.
    frame.current = requestAnimationFrame(() => all.start(({ finished }) => {
      if (!finished || running.current !== all) return;
      running.current = null;
      // At rest nothing is offset, so the next change measures true.
      for (const s of STEPS) { panes[s].x.setValue(0); panes[s].y.setValue(0); }
    }));
  }, [step]);

  useEffect(() => () => { cancelAnimationFrame(frame.current); running.current?.stop(); }, []);

  return (
    <View ref={stage} collapsable={false} style={styles.stage}>
      {STEPS.filter(s => visited.has(s)).map(s => {
        const current = s === step;
        const { opacity, x, y } = panes[s];
        return (
          <Animated.View
            key={s}
            style={[StyleSheet.absoluteFill, { opacity, transform: [{ translateX: x }, { translateY: y }] }]}
            pointerEvents={current ? 'auto' : 'none'}
            accessibilityElementsHidden={!current}
            importantForAccessibility={current ? 'auto' : 'no-hide-descendants'}
          >
            {render(s, morph !== null)}
          </Animated.View>
        );
      })}
      {morph && (
        <MorphCopy
          key={morph.key}
          morph={morph}
          card={renderCard(morph.card)}
          preview={renderPreview()}
          onDone={() => setMorph(null)}
        />
      )}
    </View>
  );
}

/** t: 0 = the moment card, 1 = the preview card. */
function MorphCopy({ morph, card, preview, onDone }: {
  morph: Morph;
  card: React.ReactNode;
  preview: React.ReactNode;
  onDone: () => void;
}) {
  const { forward } = morph;
  const t = useRef(new Animated.Value(forward ? 0 : 1)).current;

  useLayoutEffect(() => {
    let live = true;
    const done = () => { if (live) { live = false; onDone(); } };
    const anim = Animated.spring(t, {
      toValue: forward ? 1 : 0, ...SPRING.morph,
      restDisplacementThreshold: 0.002, restSpeedThreshold: 0.05, useNativeDriver: true,
    });
    const frame = requestAnimationFrame(() => anim.start(({ finished }) => { if (finished) done(); }));
    // Never leave the copy up over the real card.
    const timer = setTimeout(done, 1200);
    return () => { live = false; cancelAnimationFrame(frame); anim.stop(); clearTimeout(timer); };
  }, []);

  const frames = [morph.card, morph.preview];
  const width = Math.max(morph.card.width, morph.preview.width);
  const height = Math.max(morph.card.height, morph.preview.height);
  const tracks = boxTracks(frames, width, height);
  const along = (values: number[]) =>
    t.interpolate({ inputRange: [0, 1], outputRange: values, extrapolate: 'clamp' });
  const during = (range: number[], values: number[]) =>
    t.interpolate({ inputRange: range, outputRange: values, extrapolate: 'clamp' });
  const at = { x: along(frames.map(f => f.x)), y: along(frames.map(f => f.y)) };

  // A rounded window that travels from one card's rect to the other's without
  // stretching what is in it: four fixed boxes, one per corner.
  const clipped = (radius: number, color: string, children: React.ReactNode) => {
    const box = (track: { x: number[]; y: number[] }, inner: React.ReactNode, fill?: string) => (
      <Animated.View
        style={{
          position: 'absolute', left: 0, top: 0, width, height, borderRadius: radius, overflow: 'hidden',
          backgroundColor: fill, transform: [{ translateX: along(track.x) }, { translateY: along(track.y) }],
        }}
      >
        {inner}
      </Animated.View>
    );
    return box(tracks.a, box(tracks.b, box(tracks.c, box(tracks.d, (
      <Animated.View
        style={{
          position: 'absolute', left: 0, top: 0, width, height,
          transform: [{ translateX: along(tracks.content.x) }, { translateY: along(tracks.content.y) }],
        }}
      >
        {children}
      </Animated.View>
    ), color))));
  };

  const layer = (size: Rect, scale: Animated.AnimatedInterpolation<number> | number, children: React.ReactNode) => (
    <Animated.View
      style={{
        position: 'absolute', left: 0, top: 0, width: size.width, height: size.height,
        transformOrigin: 'top left', transform: [{ translateX: at.x }, { translateY: at.y }, { scale }],
      }}
    >
      {children}
    </Animated.View>
  );

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {/* Gone by the end: its tighter corners would show past the preview's. */}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: during([0.7, 1], [1, 0]) }]}>
        {clipped(CARD.radius, CARD.color, layer(morph.card, 1, (
          <Animated.View style={{ flex: 1, opacity: during([0, 0.2], [1, 0]) }}>{card}</Animated.View>
        )))}
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: during([0.16, 0.6], [0, 1]) }]}>
        {clipped(PREVIEW.radius, PREVIEW.color,
          layer(morph.preview, along([morph.card.width / morph.preview.width, 1]), preview))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1 },
});
