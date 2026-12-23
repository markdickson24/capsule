import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { countdownParts, displayTitle } from '../../lib/onboardingFlow';
import { MOMENTS, Moment } from '../../lib/onboardingMoments';
import LoadingBrand from '../LoadingBrand';
import PressableScale from '../PressableScale';
import { ChevronLeft, Pencil } from '../capsule/CapsuleIcons';
import { Calendar, MOMENT_STYLE } from '../create/CreateIcons';
import EntryButton from '../entry/EntryButton';
import { EyeOff } from '../entry/EntryIcons';
import { useKeyboardHeight } from '../entry/keyboard';
import { sheetBottomPadding } from '../../lib/keyboardOverlap';

const CARD = 96;
const GAP = 10;

const long = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const short = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

/** The moment rail and the capsule it makes. */
export default function MomentStep({
  firstName, moment, title, unlockDate, selectedChip, saving, skipping, error,
  onBack, onPick, onTitle, onChip, onOwnDate, onCreate, onSkip,
}: {
  firstName: string;
  moment: Moment;
  /** The person's own words; empty means the moment's seed. */
  title: string;
  unlockDate: Date;
  selectedChip: number | 'custom';
  saving: boolean;
  skipping: boolean;
  error: string;
  onBack: () => void;
  onPick: (m: Moment) => void;
  onTitle: (text: string) => void;
  onChip: (i: number) => void;
  onOwnDate: () => void;
  onCreate: () => void;
  onSkip: () => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const [typing, setTyping] = useState(false);
  const rail = useRef<ScrollView>(null);
  const countdown = countdownParts(unlockDate, new Date());
  // The sheet leaves its place only once the keyboard is there to sit on.
  const lifted = typing && keyboard > 0;
  const railBottom = useRef(0);
  const [railCovered, setRailCovered] = useState(false);

  // Typing can move the choice to a card that is off screen.
  useEffect(() => {
    const i = MOMENTS.indexOf(moment);
    rail.current?.scrollTo({ x: Math.max(0, 16 + i * (CARD + GAP) - (width - CARD) / 2), animated: true });
  }, [moment, typing]);

  const chips = [...moment.dateChips.map(c => c.label), 'Pick my own date'].map((label, i) => {
    const own = i === moment.dateChips.length;
    const on = own ? selectedChip === 'custom' : selectedChip === i;
    const color = on ? '#0A0A0A' : '#FFFFFF';
    return (
      <PressableScale
        key={label}
        style={[styles.chip, on && styles.chipOn]}
        onPress={own ? () => { Keyboard.dismiss(); onOwnDate(); } : () => onChip(i)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: on }}
      >
        {own && <Calendar size={16} color={color} />}
        <Text style={[styles.chipText, { color }]} maxFontSizeMultiplier={1.3}>{label}</Text>
      </PressableScale>
    );
  });

  const create = (
    <>
      {error ? <Text style={styles.error} maxFontSizeMultiplier={1.3}>{error}</Text> : null}
      <EntryButton
        label="Create my capsule"
        height={typing ? 48 : 56}
        color={accentColor}
        textColor={onAccentColor}
        onPress={onCreate}
        loading={saving && !skipping}
        disabled={skipping}
      />
    </>
  );

  return (
    <View style={styles.fill}>
      <View onLayout={e => { railBottom.current = e.nativeEvent.layout.height; }}>
        <TouchableOpacity
          style={[styles.back, { marginTop: insets.top - 1 }]}
          onPress={onBack}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <ChevronLeft size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={styles.heading}>
          {!lifted && (
            <Text style={styles.greeting} numberOfLines={1} maxFontSizeMultiplier={1.3}>
              {firstName ? `Nice to meet you, ${firstName}.` : 'Nice to meet you.'}
            </Text>
          )}
          <Text style={styles.question} maxFontSizeMultiplier={1.3} accessibilityRole="header">What are you waiting for?</Text>
        </View>
        <ScrollView
          ref={rail}
          horizontal
          // All or nothing: never half a rail behind the sheet.
          style={[styles.rail, railCovered && styles.hidden]}
          contentContainerStyle={styles.railContent}
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {MOMENTS.map(m => {
            const { Icon, color, tint } = MOMENT_STYLE[m.occasion];
            const on = m === moment;
            return (
              <PressableScale
                key={m.occasion}
                style={styles.card}
                haptic={false}
                onPress={() => onPick(m)}
                disabled={saving}
                accessibilityRole="radio"
                accessibilityLabel={m.label}
                accessibilityState={{ checked: on }}
              >
                <View style={[styles.tile, { backgroundColor: tint }]}><Icon size={20} color={color} /></View>
                <Text style={styles.cardLabel} numberOfLines={2} maxFontSizeMultiplier={1.3}>{m.label}</Text>
                {on && <View style={styles.ring} pointerEvents="none" />}
              </PressableScale>
            );
          })}
        </ScrollView>
      </View>

      <View
        style={[styles.sheet, lifted ? [styles.lifted, { maxHeight: height - insets.top - 8 }] : styles.fill,
          { paddingBottom: sheetBottomPadding(lifted ? keyboard : 0, insets.bottom + 10) }]}
        onLayout={e => setRailCovered(lifted && e.nativeEvent.layout.y < railBottom.current)}
      >
        <ScrollView
          style={styles.hug}
          keyboardShouldPersistTaps="handled"
          alwaysBounceVertical={false}
          showsVerticalScrollIndicator={false}
        >
          {typing ? (
            <>
              <TextInput
                style={[styles.field, styles.firstTyping]}
                value={title}
                onChangeText={onTitle}
                onBlur={() => setTyping(false)}
                autoFocus
                maxLength={100}
                placeholder={moment.titleSeed}
                placeholderTextColor={PLACEHOLDER_COLOR}
                returnKeyType="done"
                cursorColor={accentColor}
                selectionColor={accentColor}
                maxFontSizeMultiplier={1.3}
                accessibilityLabel="Capsule name"
              />
              <Text style={styles.note} maxFontSizeMultiplier={1.3}>Your words are the name. Opens {short(unlockDate)}.</Text>
              <ScrollView
                horizontal
                style={styles.chipStrip}
                contentContainerStyle={styles.chipRow}
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {chips}
              </ScrollView>
              <View style={styles.typingCreate}>{create}</View>
            </>
          ) : (
            <>
              <TouchableOpacity
                style={[styles.titleRow, styles.first]}
                onPress={() => setTyping(true)}
                accessibilityRole="button"
                accessibilityLabel={`Rename ${displayTitle(title, moment)}`}
              >
                <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>
                  {displayTitle(title, moment)}
                </Text>
                <Pencil size={18} color="#C8C8C8" />
              </TouchableOpacity>
              <Text style={styles.tapHint} maxFontSizeMultiplier={1.3}>Tap the name to use your own words</Text>

              <Text style={styles.unlocksIn} maxFontSizeMultiplier={1.3}>UNLOCKS IN</Text>
              <View style={styles.countdown}>
                {([['days', countdown.days], ['hrs', countdown.hrs], ['min', countdown.min]] as const).map(([unit, value]) => (
                  <View key={unit} style={styles.group}>
                    <Text style={styles.number} maxFontSizeMultiplier={1.3}>{value}</Text>
                    <Text style={styles.unit} maxFontSizeMultiplier={1.3}>{unit}</Text>
                  </View>
                ))}
              </View>
              <Text style={styles.opens} maxFontSizeMultiplier={1.3}>Opens {long(unlockDate)}</Text>
              <Text style={styles.flavor}>{moment.flavor}</Text>

              <View style={styles.chips}>{chips}</View>

              <View style={styles.surprise}>
                <EyeOff size={18} color="#888888" />
                <Text style={styles.surpriseText}>It stays locked for everyone — even you — until that day.</Text>
              </View>
            </>
          )}
        </ScrollView>
        {/* Outside the scroll, so a short screen still shows both buttons. */}
        {!typing && (
          <>
            <View style={styles.createWrap}>{create}</View>
            <TouchableOpacity
              style={styles.skip}
              onPress={onSkip}
              disabled={saving}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Skip for now"
              accessibilityState={{ busy: skipping, disabled: saving }}
            >
              {skipping
                ? <LoadingBrand size="small" color="#888888" />
                : <Text style={styles.skipText} maxFontSizeMultiplier={1.3}>Skip for now</Text>}
            </TouchableOpacity>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hug: { flexGrow: 0, flexShrink: 1 },
  lifted: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  hidden: { opacity: 0 },
  back: { marginLeft: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
  heading: { marginTop: 14, paddingHorizontal: 16, gap: 4 },
  greeting: { fontSize: 15, fontWeight: '500', color: '#FFFFFF' },
  question: { fontSize: 26, fontWeight: '900', letterSpacing: -0.52, color: '#FFFFFF' },
  rail: { marginTop: 15, flexGrow: 0 },
  railContent: { paddingHorizontal: 16, gap: GAP },
  card: { width: CARD, height: 116, padding: 10, borderRadius: 16, backgroundColor: '#1A1A1A', justifyContent: 'space-between' },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cardLabel: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  ring: { ...StyleSheet.absoluteFillObject, borderRadius: 16, borderWidth: 3, borderColor: '#FFFFFF' },
  sheet: { marginTop: 18, paddingHorizontal: 16, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: '#1A1A1A' },
  first: { marginTop: 22 },
  firstTyping: { marginTop: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flexShrink: 1, fontSize: 26, fontWeight: '900', letterSpacing: -0.52, color: '#FFFFFF' },
  tapHint: { marginTop: 5, fontSize: 13, fontWeight: '500', color: '#888888' },
  field: { height: 52, borderRadius: 14, backgroundColor: '#242424', paddingHorizontal: 16, fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
  note: { marginTop: 8, fontSize: 13, fontWeight: '500', color: '#888888' },
  unlocksIn: { marginTop: 18, fontSize: 11, fontWeight: '600', color: '#888888' },
  countdown: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 },
  group: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  number: { fontSize: 44, fontWeight: '900', letterSpacing: -0.88, fontVariant: ['tabular-nums'], color: '#FFFFFF' },
  unit: { fontSize: 14, fontWeight: '500', color: '#FFFFFF' },
  opens: { marginTop: 7, fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  flavor: { marginTop: 4, fontSize: 13, fontWeight: '500', color: '#888888' },
  chips: { marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipStrip: { marginTop: 10, flexGrow: 0 },
  chipRow: { gap: 8 },
  chip: { height: 43, borderRadius: 22, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#242424' },
  chipOn: { backgroundColor: '#FFFFFF' },
  chipText: { fontSize: 14, fontWeight: '600' },
  surprise: { marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 8 },
  surpriseText: { flex: 1, fontSize: 13, fontWeight: '500', color: '#888888' },
  createWrap: { marginTop: 20, gap: 10 },
  typingCreate: { marginTop: 10, gap: 10 },
  error: { fontSize: 14, fontWeight: '500', textAlign: 'center', color: '#FF3B30' },
  skip: { marginTop: 22, alignSelf: 'center' },
  skipText: { fontSize: 15, fontWeight: '600', color: '#888888' },
});
