import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, View, Text, Pressable, FlatList, StyleSheet, useWindowDimensions,
  NativeScrollEvent, NativeSyntheticEvent,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { heroDateLine, heroUnits } from '../../lib/homeCapsules';
import { haptics } from '../../lib/haptics';
import { useEntrance, usePressScale } from '../../lib/motion';
import PressableScale from '../PressableScale';
import type { MorphOrigin } from '../CapsuleMorph';
import RollingText from '../RollingText';
import type { HomeCapsule } from '../../lib/homeTypes';
import AvatarStack from './AvatarStack';
import { Camera, Lock, Plus } from './HomeIcons';
import { useNow } from './useNow';

const MARGIN = 16;
const CARD_HEIGHT = 340;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_PAGES = 5;
const EMPTY_GRADIENT = ['#FC6A5B', '#B0447A', '#24164F'] as const;

// SVG stand-in for Figma's blurred 300pt circle (#FFD3A5 at 35%, 30pt blur).
function Glow() {
  return (
    <Svg width={420} height={420} style={styles.glow} pointerEvents="none">
      <Defs>
        <RadialGradient id="heroGlow" cx="210" cy="210" r="210" gradientUnits="userSpaceOnUse">
          <Stop offset="0.43" stopColor="#FFD3A5" stopOpacity={0.35} />
          <Stop offset="0.57" stopColor="#FFD3A5" stopOpacity={0.29} />
          <Stop offset="0.71" stopColor="#FFD3A5" stopOpacity={0.175} />
          <Stop offset="0.86" stopColor="#FFD3A5" stopOpacity={0.05} />
          <Stop offset="1" stopColor="#FFD3A5" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx={210} cy={210} r={210} fill="url(#heroGlow)" />
    </Svg>
  );
}

/** Darker all over than on the gradient: white text sits on a photo. */
function CoverScrim() {
  return <LinearGradient colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.75)']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />;
}

function Backdrop({ colors, cover }: { colors: readonly [string, string, string]; cover?: HomeCapsule['cover'] }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {/* ~152deg in CSS terms, on a 361×340 card. */}
      <LinearGradient
        colors={colors}
        locations={[0.143, 0.536, 0.857]}
        start={{ x: 0.19, y: -0.11 }}
        end={{ x: 0.81, y: 1.11 }}
        style={StyleSheet.absoluteFill}
      />
      {cover ? (
        <>
          <Image
            source={{ uri: cover.url, cacheKey: cover.cacheKey }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={220}
            recyclingKey={cover.cacheKey}
          />
          <CoverScrim />
        </>
      ) : (
        <>
          <Glow />
          <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)']} locations={[0.45, 1]} style={StyleSheet.absoluteFill} />
        </>
      )}
    </View>
  );
}

/**
 * The numerals shrink as one row when they'd overflow ("365 days" on a 375pt
 * phone). Estimated from character counts: adjustsFontSizeToFit can't scale
 * several sibling Texts together.
 */
function Countdown({ targetAt, width, fontScale }: {
  targetAt: string;
  width: number;
  fontScale: number;
}) {
  // Owns the fast clock, so a last-day tick re-renders digits and nothing else.
  const target = new Date(targetAt).getTime();
  const [underADay, setUnderADay] = useState(() => target - Date.now() < DAY_MS);
  const now = useNow(underADay ? 1000 : 60_000, target);
  if (!underADay && target - now < DAY_MS) setUnderADay(true);
  const units = heroUnits(targetAt, now);
  if (units.length === 0) return null;

  const digits = units.reduce((n, u) => n + u.value.length, 0);
  const letters = units.reduce((n, u) => n + u.unit.length, 0);
  const gaps = 3 * units.length + 12 * (units.length - 1);
  const natural = (digits * 31 + letters * 8.6) * fontScale;
  const scale = Math.min(1, (width - gaps) / natural);
  return (
    <View style={styles.numeralRow}>
      {units.map((u, i) => (
        <React.Fragment key={i}>
          <View style={[styles.digits, i > 0 && styles.numeralGap]}>
            {Array.from(u.value).map((char, d) => (
              // Keyed from the right, so 100 → 99 keeps its columns.
              <RollingText key={u.value.length - d} text={char} distance={22 * scale} style={[styles.numeral, { fontSize: 50 * scale }]} maxFontSizeMultiplier={1.2} />
            ))}
          </View>
          <Text style={[styles.unit, { fontSize: 15 * scale }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{u.unit}</Text>
        </React.Fragment>
      ))}
    </View>
  );
}

function chipLabel(count: number | null) {
  if (count === null) return 'Locked';
  if (count === 0) return 'Locked · No memories yet';
  return `Locked · ${count} ${count === 1 ? 'memory' : 'memories'} inside`;
}

const HeroCard = React.memo(function HeroCard({ capsule, width, onPress, onLongPress, onAdd, innerRef }: {
  capsule: HomeCapsule;
  width: number;
  onPress: (capsuleId: string, origin: MorphOrigin) => void;
  onLongPress: (capsuleId: string, origin: MorphOrigin) => void;
  onAdd: (capsuleId: string) => void;
  innerRef?: (node: any) => void;
}) {
  const { fontScale } = useWindowDimensions();
  const press = usePressScale(0.97);
  const shown = useRef(new Animated.Value(1)).current;
  const card = useRef<any>(null);
  const setCard = useCallback((node: any) => { card.current = node; innerRef?.(node); }, [innerRef]);
  // Aligned to the target, so the card flips to "Opening…" on time.
  const now = useNow(60_000, capsule.targetAt ? new Date(capsule.targetAt).getTime() : undefined);
  const together = capsule.phase === 'together';
  const upcoming = capsule.phase === 'upcoming';
  const origin = (): MorphOrigin => ({
    node: card.current, radius: 26, colors: capsule.palette.hero, cover: capsule.cover,
    icon: together ? 'together' : 'lock', shown,
    veil: capsule.cover ? <CoverScrim /> : <Backdrop colors={capsule.palette.hero} />,
    face: content,
  });
  const open = () => onPress(capsule.id, origin());
  const due = !together && !!capsule.targetAt && new Date(capsule.targetAt).getTime() <= now;
  const units = !together && !due && capsule.targetAt
    ? heroUnits(capsule.targetAt, now)
    : [];
  const eyebrow = together ? 'OPENS WHEN' : due ? null : upcoming ? 'STARTS IN' : 'OPENS IN';
  const headline = together ? 'You’re all together' : due ? (upcoming ? 'Starting…' : 'Opening…') : null;
  const chip = chipLabel(capsule.mediaCount);
  const dateLine = heroDateLine(capsule, now);
  const countdownLabel = headline
    ? (together ? `Opens when you’re all together` : headline)
    : `${upcoming ? 'Starts in' : 'Opens in'} ${units.map(u => `${Number(u.value)} ${u.unit}`).join(' ')}`;
  const label = [capsule.title, chip, countdownLabel, dateLine].filter(Boolean).join(', ');

  const content = (
    <>
        <View
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View style={styles.chip}>
            <Lock size={13} strokeWidth={2.2} />
            <Text style={styles.chipText} numberOfLines={1} maxFontSizeMultiplier={1.2}>{chip}</Text>
          </View>
          <View style={styles.countdown}>
            {eyebrow && <Text style={styles.eyebrow} maxFontSizeMultiplier={1.2}>{eyebrow}</Text>}
            {headline ? (
              <Text style={styles.headline} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.2}>{headline}</Text>
            ) : (
              capsule.targetAt && <Countdown targetAt={capsule.targetAt} width={width - 40} fontScale={Math.min(fontScale, 1.2)} />
            )}
          </View>
          <View style={styles.titleBlock}>
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.2}>{capsule.title}</Text>
            {dateLine ? (
              <Text style={styles.date} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.2}>{dateLine}</Text>
            ) : null}
          </View>
        </View>
        <View style={styles.footer} pointerEvents="box-none">
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <AvatarStack members={capsule.members} size={30} max={4} />
          </View>
          <PressableScale
            style={styles.pill}
            scaleTo={0.9}
            onPress={() => (capsule.canAdd ? onAdd(capsule.id) : open())}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={capsule.canAdd ? `Add photos to ${capsule.title}` : `Open ${capsule.title}`}
          >
            {capsule.canAdd && <Camera size={16} color="#0A0A0A" />}
            <Text style={styles.pillText} maxFontSizeMultiplier={1.2}>{capsule.canAdd ? 'Add photos' : 'Open'}</Text>
          </PressableScale>
        </View>
    </>
  );

  return (
    <Animated.View ref={setCard} collapsable={false} style={[styles.card, { opacity: shown, transform: [{ scale: press.scale }] }]}>
      <Backdrop colors={capsule.palette.hero} cover={capsule.cover} />
      {/* A sibling under the content, not its parent, so VoiceOver can reach
          both this and the pill. */}
      <Pressable
        style={({ pressed }) => [StyleSheet.absoluteFill, pressed && styles.pressed]}
        onPress={() => { haptics.light(); open(); }}
        onLongPress={() => onLongPress(capsule.id, origin())}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        delayLongPress={400}
        accessibilityRole="button"
        accessibilityLabel={label}
      />
      {content}
    </Animated.View>
  );
});

function EmptyCard({ first, onCreate, innerRef }: { first?: boolean; onCreate: () => void; innerRef?: (node: any) => void }) {
  return (
    <View ref={innerRef} collapsable={false} style={styles.emptyCard}>
      <Backdrop colors={EMPTY_GRADIENT} />
      <View style={styles.emptyText}>
        {!first && <Text style={styles.eyebrow} maxFontSizeMultiplier={1.2}>NOTHING COUNTING DOWN</Text>}
        <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={1.2}>{first ? 'Make your first capsule' : 'Start your next capsule'}</Text>
        {first && <Text style={styles.date} maxFontSizeMultiplier={1.2}>Everyone adds photos and videos. They open together on the day you pick.</Text>}
      </View>
      <PressableScale
        style={[styles.pill, styles.emptyPill]}
        scaleTo={0.92}
        onPress={onCreate}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="New capsule"
      >
        <Plus size={16} color="#0A0A0A" strokeWidth={2.4} />
        <Text style={styles.pillText} maxFontSizeMultiplier={1.2}>New capsule</Text>
      </PressableScale>
    </View>
  );
}

/** Neighbouring pages sit slightly back and grow as they're swiped in. */
function pageStyle(scrollX: Animated.Value, i: number, width: number) {
  const inputRange = [(i - 1) * width, i * width, (i + 1) * width];
  return {
    opacity: scrollX.interpolate({ inputRange, outputRange: [0.6, 1, 0.6], extrapolate: 'clamp' }),
    transform: [{ scale: scrollX.interpolate({ inputRange, outputRange: [0.92, 1, 0.92], extrapolate: 'clamp' }) }],
  };
}

/** Full-bleed: render with no horizontal padding around it. */
export default function NextUnlockHero({ capsules, first, onPress, onLongPress, onAdd, onCreate, innerRef }: {
  capsules: HomeCapsule[];
  /** No capsules at all yet: the empty card introduces the app. */
  first?: boolean;
  onPress: (capsuleId: string, origin: MorphOrigin) => void;
  onLongPress: (capsuleId: string, origin: MorphOrigin) => void;
  onAdd: (capsuleId: string) => void;
  onCreate: () => void;
  innerRef?: (node: any) => void;
}) {
  const { width } = useWindowDimensions();
  const pages = capsules.slice(0, MAX_PAGES);
  const listRef = useRef<FlatList<HomeCapsule>>(null);
  const [index, setIndex] = useState(0);
  const active = Math.max(0, Math.min(index, pages.length - 1));

  const entrance = useEntrance(1);

  // Drives the page scale and the dots natively, so they track the finger.
  const scrollX = useRef(new Animated.Value(0)).current;
  const scrolled = useRef(onScroll);
  scrolled.current = onScroll;
  const handleScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { x: scrollX } } }],
    { useNativeDriver: true, listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => scrolled.current(e) },
  ), [scrollX]);

  // The list got shorter (a capsule unlocked) or the window resized: keep the
  // offset on a real page.
  useEffect(() => {
    if (pages.length === 0) return;
    if (index !== active) setIndex(active);
    listRef.current?.scrollToOffset({ offset: active * width, animated: false });
  }, [pages.length, width]);

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const next = Math.round(e.nativeEvent.contentOffset.x / width);
    if (next !== index && next >= 0 && next < pages.length) {
      haptics.selection();
      setIndex(next);
    }
  }

  if (pages.length === 0) {
    return <Animated.View style={entrance}><EmptyCard first={first} onCreate={onCreate} innerRef={innerRef} /></Animated.View>;
  }

  return (
    <Animated.View style={entrance}>
      <Animated.FlatList
        ref={listRef}
        data={pages}
        keyExtractor={c => c.id}
        horizontal
        pagingEnabled
        scrollEnabled={pages.length > 1}
        showsHorizontalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        style={styles.list}
        renderItem={({ item, index: i }) => (
          <Animated.View style={[{ width, paddingHorizontal: MARGIN }, pageStyle(scrollX, i, width)]}>
            <HeroCard
              capsule={item}
              width={width - MARGIN * 2}
              innerRef={i === 0 ? innerRef : undefined}
              onPress={onPress}
              onLongPress={onLongPress}
              onAdd={onAdd}
            />
          </Animated.View>
        )}
      />
      {pages.length > 1 && (
        <View style={[styles.dots, { width: pages.length * 12 + 6 }]} accessible accessibilityLabel={`Capsule ${active + 1} of ${pages.length}`}>
          {pages.map((c, i) => (
            // The long dot takes 12pt more; the ones after it make room.
            <Animated.View
              key={c.id}
              style={[styles.dot, i > 0 && {
                transform: [{ translateX: scrollX.interpolate({ inputRange: [(i - 1) * width, i * width], outputRange: [12, 0], extrapolate: 'clamp' }) }],
              }]}
            />
          ))}
          <Animated.View style={[styles.dot, styles.dotActive, { transform: [{ translateX: Animated.multiply(scrollX, 12 / width) }] }]} />
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 0 },
  card: { height: CARD_HEIGHT, borderRadius: 26, overflow: 'hidden' },
  glow: { position: 'absolute', left: 90, top: -180 },
  pressed: { backgroundColor: 'rgba(0,0,0,0.12)' },
  chip: {
    position: 'absolute', top: 16, left: 16, maxWidth: '90%',
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingTop: 6, paddingBottom: 6, paddingLeft: 10, paddingRight: 12,
    borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.35)',
  },
  chipText: { flexShrink: 1, fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  countdown: { position: 'absolute', top: 66, left: 20, right: 20 },
  eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 1.7, color: 'rgba(255,255,255,0.7)' },
  numeralRow: { flexDirection: 'row', alignItems: 'baseline', height: 66 },
  digits: { flexDirection: 'row' },
  numeral: { fontWeight: '900', letterSpacing: -2, color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  numeralGap: { marginLeft: 12 },
  unit: { marginLeft: 3, fontWeight: '700', color: 'rgba(255,255,255,0.7)' },
  headline: { marginTop: 8, fontSize: 36, fontWeight: '900', letterSpacing: -1, color: '#FFFFFF' },
  titleBlock: { position: 'absolute', top: 200, left: 20, right: 20, gap: 4 },
  title: { fontSize: 24, fontWeight: '800', letterSpacing: -0.5, color: '#FFFFFF' },
  date: { fontSize: 14, fontWeight: '500', color: 'rgba(255,255,255,0.75)' },
  footer: {
    position: 'absolute', top: 276, left: 20, right: 20, height: 44,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  pill: {
    marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingTop: 12, paddingBottom: 12, paddingLeft: 16, paddingRight: 18,
    borderRadius: 999, backgroundColor: '#FFFFFF',
  },
  pillText: { fontSize: 15, fontWeight: '700', color: '#0A0A0A' },
  dots: { flexDirection: 'row', alignSelf: 'center', gap: 6, marginTop: 12 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  dotActive: { position: 'absolute', left: 0, width: 18, backgroundColor: '#FFFFFF' },
  emptyCard: { marginHorizontal: MARGIN, borderRadius: 26, overflow: 'hidden', padding: 20, gap: 16 },
  emptyText: { gap: 6 },
  emptyPill: { marginLeft: 0, alignSelf: 'flex-start' },
});
