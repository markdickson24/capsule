import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { CapsuleWordmark } from '../brand/Logo';
import { BRAND_CORAL } from '../../lib/brandPaths';
import {
  detailColumns, fitSize, printLine,
  StoryAward, StoryDetails, StoryFormat, StoryPhoto, StoryStyle, WaitWords,
} from '../../lib/storyShare';

// Every number in this file is in points on a 360x640 card (the Figma frame),
// multiplied by k = width / 360 so the preview and the export are the same drawing.

type CardProps = {
  width: number;
  style: StoryStyle;
  format: StoryFormat;
  details: StoryDetails;
  words: WaitWords;
  award?: StoryAward | null;
  photos: StoryPhoto[];
  onReady?: () => void;
  onError?: () => void;
};

const Card = createContext<{ k: number; loaded: (slot: string) => void; failed: () => void }>({
  k: 1, loaded: () => {}, failed: () => {},
});

export function photosShown(
  style: StoryStyle,
  format: StoryFormat,
  award: StoryAward | null | undefined,
  photos: StoryPhoto[],
): StoryPhoto[] {
  if (award) return photos.slice(0, 1);
  if (format === 'several') return photos.slice(0, 4);
  if (format === 'sticker' && style === 'full') return [];
  return photos.slice(0, 1);
}

/** Reports when the exported photos are in. Keyed by the caller, so a change of layout or photos starts over. */
function Loading({ k, count, onReady, onError, children }: {
  k: number;
  count: number;
  onReady?: () => void;
  onError?: () => void;
  children: React.ReactNode;
}) {
  const slots = useRef(new Set<string>());
  const sent = useRef(false);
  const check = () => {
    if (sent.current || slots.current.size < count) return;
    sent.current = true;
    onReady?.();
  };
  useEffect(check, []);
  const value = {
    k,
    loaded: (slot: string) => { slots.current.add(slot); check(); },
    failed: () => onError?.(),
  };
  return <Card.Provider value={value}>{children}</Card.Provider>;
}

type Rect = { x: number; y: number; w: number; h: number };

function useRect({ x, y, w, h }: Rect): ViewStyle {
  const { k } = useContext(Card);
  return { position: 'absolute', left: x * k, top: y * k, width: w * k, height: h * k };
}

/** `slot` marks a photo that is part of the exported image; a preview backdrop has none. */
function Photo({ photo, slot, ...rect }: Rect & { photo?: StoryPhoto; slot?: string }) {
  const { loaded, failed } = useContext(Card);
  // The placeholder goes once the photo is in, or it rims the edges of a tilted one.
  const [shown, setShown] = useState<string>();
  return (
    <View style={[useRect(rect), styles.photo, !!photo && shown === photo.cacheKey && styles.clear]}>
      {photo && (
        <Image
          source={{ uri: photo.url, cacheKey: photo.cacheKey }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={0}
          onLoad={() => {
            setShown(photo.cacheKey);
            if (slot) loaded(slot);
          }}
          onError={slot ? failed : undefined}
        />
      )}
    </View>
  );
}

function Shade({ y, h, from, to, opacity = 1 }: { y: number; h: number; from: number; to: number; opacity?: number }) {
  return (
    <LinearGradient
      colors={[`rgba(5,5,8,${from})`, `rgba(5,5,8,${to})`]}
      style={[useRect({ x: 0, y, w: 360, h }), { opacity }]}
    />
  );
}

/** The system font's natural line height, per point of size. */
const FONT_LINE = 1.193;

function T({ children, x, y, w, size, weight, lh = 1.28, ls = 0, color = '#FFFFFF', center, shadow, lines = 1, style }: {
  children: React.ReactNode;
  x?: number;
  y?: number;
  w?: number;
  size: number;
  weight: TextStyle['fontWeight'];
  lh?: number;
  /** Letter spacing as Figma gives it: a percentage of the size. */
  ls?: number;
  color?: string;
  center?: boolean;
  shadow?: boolean;
  lines?: number;
  style?: StyleProp<TextStyle>;
}) {
  const { k } = useContext(Card);
  // iOS clips descenders under a tight line height, and a text shadow at the frame edge.
  // Padding cancelled by margin gives both room without moving anything.
  const top = shadow ? 9 * k : 0;
  const bottom = Math.max(shadow ? 9 * k : 0, lh < 1.15 ? size * 0.2 * k : 0);
  // Figma centres the glyphs in a tight line; iOS leaves them high by half the difference
  // from the font's own line height.
  const drop = Math.max(0, (FONT_LINE - lh) / 2) * size * k;
  return (
    <Text
      allowFontScaling={false}
      numberOfLines={lines}
      style={[
        {
          fontSize: size * k,
          fontWeight: weight,
          lineHeight: size * lh * k,
          letterSpacing: (size * ls * k) / 100,
          color,
          textAlign: center ? 'center' : 'left',
          paddingTop: top,
          marginTop: -top,
          paddingBottom: bottom,
          marginBottom: -bottom,
          transform: [{ translateY: drop }],
        },
        y !== undefined && { position: 'absolute', left: (x ?? 0) * k, top: y * k },
        w !== undefined && { width: w * k },
        shadow && {
          textShadowColor: 'rgba(0,0,0,0.35)',
          textShadowOffset: { width: 0, height: k },
          textShadowRadius: 8 * k,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

/** The huge wait. When a long one has to shrink it stays on the same baseline. */
function Big({ text, x, y, w, base, center, shadow }: {
  text: string; x: number; y: number; w: number; base: number; center?: boolean; shadow?: boolean;
}) {
  const { k } = useContext(Card);
  const box = useRect({ x, y, w, h: base });
  const size = fitSize(text, base, w, base * 0.6);
  // Where the baseline sits above the bottom of a line-height-1 box, as a share of the size.
  const lift = (0.241 - (FONT_LINE - 1) / 2) * (base - size) * k;
  return (
    <View style={[box, styles.bottom]}>
      <View style={{ marginBottom: lift }}>
        <T size={size} weight="800" lh={1} ls={-5} center={center} shadow={shadow}>
          {text}
        </T>
      </View>
    </View>
  );
}

function Wordmark({ x, y, w, color }: { x: number; y: number; w: number; color?: string }) {
  const { k } = useContext(Card);
  return <CapsuleWordmark width={w * k} color={color} style={{ position: 'absolute', left: x * k, top: y * k }} />;
}

function Columns({ details, style, shadow }: { details: StoryDetails; style: StyleProp<ViewStyle>; shadow?: boolean }) {
  const { k } = useContext(Card);
  return (
    <View style={[styles.columns, { gap: 26 * k }, style]}>
      {detailColumns(details).map(c => (
        <View key={c.label} style={styles.column}>
          <T size={17} weight="700" ls={-1} shadow={shadow}>{c.value}</T>
          <T size={13} weight="500" ls={-1} shadow={shadow} color="rgba(255,255,255,0.86)">{c.label}</T>
        </View>
      ))}
    </View>
  );
}

function Print({ rotate, children, ...rect }: Rect & { rotate: number; children: React.ReactNode }) {
  const { k } = useContext(Card);
  return (
    // Core Animation clips a rotated photo with jagged edges; rasterising the flat print first smooths them.
    <View
      shouldRasterizeIOS
      style={[
        useRect(rect),
        {
          backgroundColor: '#FFFFFF',
          borderRadius: 4 * k,
          boxShadow: `0px ${10 * k}px ${24 * k}px rgba(64,8,0,0.28)`,
          transform: [{ rotate: `${rotate}deg` }],
        },
      ]}
    >
      {children}
    </View>
  );
}

function PrintTitle({ title, y, w, size = 20 }: { title: string; y: number; w: number; size?: number }) {
  return (
    <T x={14} y={y} w={w} size={fitSize(title, size, w, size * 0.75)} weight="700" ls={-1} color="#0A0A0A">
      {title}
    </T>
  );
}

function PrintNote({ text, y, w }: { text: string; y: number; w: number }) {
  return <T x={14} y={y} w={w} size={fitSize(text, 13, w * 0.9, 10)} weight="500" ls={-1} color="#5A5A5A">{text}</T>;
}

// ---- Full photo ----

function fullSeveralRects(count: number): Rect[] {
  if (count === 2) return [{ x: 0, y: 0, w: 360, h: 318 }, { x: 0, y: 322, w: 360, h: 318 }];
  const a = { x: 0, y: 0, w: 178, h: 290 };
  const b = { x: 0, y: 294, w: 178, h: 346 };
  if (count === 3) return [{ x: 182, y: 0, w: 178, h: 640 }, a, b];
  return [{ x: 182, y: 224, w: 178, h: 416 }, a, { x: 182, y: 0, w: 178, h: 220 }, b];
}

function FullText({ details, words }: { details: StoryDetails; words: WaitWords }) {
  const { k } = useContext(Card);
  return (
    <>
      <Wordmark x={22} y={82} w={112} />
      {words.lead !== null && <T x={24} y={328} w={312} size={21} weight="600" ls={-1}>{words.lead}</T>}
      <Big text={words.big} x={20} y={350} w={334} base={80} />
      <T x={24} y={434} w={312} size={21} weight="600" ls={-1}>{words.tail}</T>
      <T x={24} y={470} w={312} size={fitSize(details.title, 19, 312, 14)} weight="700" ls={-1}>{details.title}</T>
      <Columns details={details} style={{ position: 'absolute', left: 24 * k, top: 496 * k, width: 312 * k }} />
    </>
  );
}

function FullCard({ format, details, words, photos }: CardProps) {
  const several = format === 'several' && photos.length > 1;
  if (several) {
    const rects = fullSeveralRects(Math.min(photos.length, 4));
    return (
      <>
        {rects.map((r, i) => <Photo key={i} slot={`${i}`} photo={photos[i]} {...r} />)}
        <Shade y={0} h={170} from={0.55} to={0} />
        <Shade y={220} h={420} from={0} to={0.95} />
        <Shade y={220} h={420} from={0} to={0.95} opacity={0.5} />
        <FullText details={details} words={words} />
      </>
    );
  }
  return (
    <>
      <Photo slot="0" photo={photos[0]} x={0} y={0} w={360} h={640} />
      <Shade y={0} h={170} from={0.45} to={0} />
      <Shade y={280} h={360} from={0} to={0.86} />
      <FullText details={details} words={words} />
    </>
  );
}

function FullAward({ details, award, photos }: CardProps & { award: StoryAward }) {
  const { k } = useContext(Card);
  const n = award.label.length;
  const size = n <= 36 ? 36 : n <= 56 ? 32 : n <= 70 ? 28 : 24;
  return (
    <>
      <Photo slot="0" photo={photos[0]} x={0} y={0} w={360} h={640} />
      <Shade y={0} h={170} from={0.45} to={0} />
      <Shade y={240} h={400} from={0} to={0.9} />
      <Wordmark x={22} y={82} w={112} />
      {/* Anchored at the title's bottom (y 497), so a longer award name grows upward. */}
      <View style={{ position: 'absolute', left: 24 * k, bottom: 142.8 * k, width: 316 * k }}>
        <T size={19} weight="600" ls={-1}>{award.lead}</T>
        <View style={{ marginTop: 4 * k, marginBottom: 14.6 * k }}>
          <T size={size} weight="800" lh={1.02} ls={-4} lines={4}>{award.label}</T>
        </View>
        <T size={15} weight="500" ls={-1}>{details.title}</T>
      </View>
    </>
  );
}

// ---- Print ----

function PrintLines({ words }: { words: WaitWords }) {
  return (
    <>
      <T x={20} y={473} w={320} size={fitSize(words.line1, 26, 320, 19)} weight="800" lh={1.08} ls={-3} center>
        {words.line1}
      </T>
      <T x={20} y={501} w={320} size={fitSize(words.line2, 26, 320, 19)} weight="800" lh={1.08} ls={-3} center color="#0A0A0A">
        {words.line2}
      </T>
    </>
  );
}

function PrintSeveral({ details, photos }: CardProps) {
  const count = Math.min(photos.length, 4);
  // Two photos: the pair is nudged apart so it sits balanced on the card.
  const back = count === 2
    ? [{ x: 153, y: 133, w: 158, h: 174, rotate: 7, ph: 150 }]
    : [
        { x: 17, y: 119, w: 158, h: 186, rotate: -8, ph: 162 },
        { x: 183, y: 129, w: 158, h: 174, rotate: 7, ph: 150 },
        { x: 201, y: 285, w: 150, h: 154, rotate: -6, ph: 130 },
      ].slice(0, count - 1);
  const front = count === 2 ? { x: 48, y: 221 } : count === 3 ? { x: 102, y: 225 } : { x: 40, y: 225 };
  return (
    <>
      {back.map(({ ph, ...p }, i) => (
        <Print key={i} {...p}>
          <Photo slot={`${i + 1}`} photo={photos[i + 1]} x={12} y={12} w={p.w - 24} h={ph} />
        </Print>
      ))}
      <Print {...front} w={196} h={238} rotate={3}>
        <Photo slot="0" photo={photos[0]} x={12} y={12} w={172} h={164} />
        <PrintTitle title={details.title} y={184} w={168} size={18} />
        <PrintNote text={printLine(details)} y={208.3} w={168} />
      </Print>
    </>
  );
}

function PrintCard(props: CardProps) {
  const { format, details, words, photos } = props;
  return (
    <>
      <Wordmark x={100} y={66} w={160} />
      {format === 'several' && photos.length > 1 ? (
        <PrintSeveral {...props} />
      ) : (
        <Print x={52} y={128} w={256} h={324} rotate={-3}>
          <Photo slot="0" photo={photos[0]} x={12} y={12} w={232} h={246} />
          <PrintTitle title={details.title} y={266} w={228} />
          <PrintNote text={printLine(details)} y={293} w={228} />
        </Print>
      )}
      <PrintLines words={words} />
    </>
  );
}

function PrintAward({ details, award, photos }: CardProps & { award: StoryAward }) {
  const n = award.label.length;
  const size = n <= 50 ? 26 : n <= 66 ? 23 : 20;
  return (
    <>
      <Wordmark x={100} y={66} w={160} />
      <Print x={60} y={125} w={240} h={318} rotate={3}>
        <Photo slot="0" photo={photos[0]} x={12} y={12} w={216} h={240} />
        <PrintTitle title={details.title} y={260} w={212} />
        <PrintNote text="Voted by my friends" y={287} w={212} />
      </Print>
      <T x={24} y={472} w={312} size={size} weight="800" lh={1.06} ls={-3} center lines={3}>{award.label}</T>
    </>
  );
}

// ---- Sticker ----

/** Where the sticker sits on the card preview, and the clear room it needs when exported alone. */
const STICKER = {
  full: { x: 30, y: 290, w: 300, h: 256, pad: 20 },
  print: { x: 57.8, y: 133.7, w: 244.5, h: 344.7, pad: 40 },
};

/** The sticker, drawn in its STICKER box. */
function Sticker({ style, details, words, photos }: CardProps) {
  const { k } = useContext(Card);
  if (style === 'print') {
    return (
      <Print x={11.25} y={7.35} w={222} h={330} rotate={-4}>
        <Photo slot="0" photo={photos[0]} x={12} y={12} w={198} h={212} />
        <PrintTitle title={details.title} y={232} w={194} />
        <PrintNote text={words.sticker} y={259} w={194} />
        <Wordmark x={10} y={284} w={92} color={BRAND_CORAL} />
      </Print>
    );
  }
  const line = { x: 0, w: 300, center: true, shadow: true };
  return (
    <>
      {words.lead !== null && <T {...line} y={0} size={18} weight="600" ls={-1}>{words.lead}</T>}
      <Big {...line} text={words.big} y={22} base={72} />
      <T {...line} y={98} size={18} weight="600" ls={-1}>{words.tail}</T>
      <T {...line} y={134} size={fitSize(details.title, 18, 300, 13.5)} weight="700" ls={-1}>{details.title}</T>
      <Columns
        details={details}
        shadow
        style={{ position: 'absolute', left: 0, top: 162 * k, width: 300 * k, justifyContent: 'center' }}
      />
      <Wordmark x={100} y={216} w={100} />
    </>
  );
}

function StickerPreview(props: CardProps) {
  const { style, photos } = props;
  const box = useRect(STICKER[style]);
  return (
    <>
      <Photo photo={photos[1] ?? photos[0]} x={0} y={0} w={360} h={640} />
      {style === 'full' && <View style={[StyleSheet.absoluteFill, styles.dim]} />}
      <View style={box}>
        <Sticker {...props} />
      </View>
    </>
  );
}

// ---- Exports ----

function layoutKey({ style, format, award, photos }: CardProps) {
  return [style, format, award?.label, ...photos.map(p => `${p.cacheKey} ${p.url}`)].join('|');
}

function describe({ details, words, award }: CardProps) {
  const said = award ? [award.lead, award.label] : [words.lead, words.big, words.tail];
  return `${details.title}, ${said.filter(Boolean).join(' ')}`;
}

function Layout(props: CardProps) {
  const { style, format, award } = props;
  if (award) {
    return style === 'full' ? <FullAward {...props} award={award} /> : <PrintAward {...props} award={award} />;
  }
  if (format === 'sticker') return <StickerPreview {...props} />;
  return style === 'full' ? <FullCard {...props} /> : <PrintCard {...props} />;
}

/** The 360:640 card. For the sticker format this is only the preview, over a backdrop photo. */
export function StoryCard(props: CardProps) {
  const { width, style, format, award, photos, onReady, onError } = props;
  const k = width / 360;
  const background = !award && format === 'sticker' ? '#000000'
    : style === 'print' ? BRAND_CORAL
    : format === 'several' && !award ? '#0A0A0A'
    : '#000000';
  return (
    <View
      collapsable={false}
      accessible
      accessibilityLabel={describe(props)}
      style={{ width, height: 640 * k, overflow: 'hidden', backgroundColor: background }}
    >
      <Loading
        key={layoutKey(props)}
        k={k}
        count={photosShown(style, format, award, photos).length}
        onReady={onReady}
        onError={onError}
      >
        <Layout {...props} />
      </Loading>
    </View>
  );
}

/** The sticker alone on transparency, with room for its tilt and shadows. */
export function StorySticker(props: CardProps) {
  const { width, style, photos, onReady, onError } = props;
  const k = width / 360;
  const { w, h, pad } = STICKER[style];
  return (
    <View
      collapsable={false}
      accessible
      accessibilityLabel={describe(props)}
      style={{ width: (w + 2 * pad) * k, height: (h + 2 * pad) * k }}
    >
      <Loading
        key={layoutKey(props)}
        k={k}
        count={photosShown(style, 'sticker', null, photos).length}
        onReady={onReady}
        onError={onError}
      >
        <View style={{ position: 'absolute', left: pad * k, top: pad * k, width: w * k, height: h * k }}>
          <Sticker {...props} />
        </View>
      </Loading>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { backgroundColor: '#2A2A2A', overflow: 'hidden' },
  clear: { backgroundColor: 'transparent' },
  bottom: { justifyContent: 'flex-end' },
  columns: { flexDirection: 'row' },
  column: { flexShrink: 1 },
  dim: { backgroundColor: 'rgba(0,0,0,0.3)' },
});
