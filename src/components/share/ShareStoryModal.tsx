import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, PixelRatio, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { initialWindowMetrics, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot, { ViewShotRef } from 'react-native-view-shot';
import { haptics } from '../../lib/haptics';
import { reportError } from '../../lib/sentry';
import { sendStory, StoryDestination } from '../../lib/storyDestinations';
import {
  defaultPicks, formatsFor, reminderFor,
  StoryAward, StoryDetails, StoryFormat, StoryPhoto, StoryStyle, WaitWords,
} from '../../lib/storyShare';
import { toast } from '../../lib/toast';
import PressableScale from '../PressableScale';
import ToastHost from '../ToastHost';
import { ChatIcon, CloseIcon, InstaIcon, MoreIcon, SaveIcon, SnapIcon } from './ShareStoryIcons';
import { photosShown, StoryCard, StorySticker } from './StoryCard';
import StoryPhotoPicker from './StoryPhotoPicker';

export type ShareStoryProps = {
  visible: boolean;
  onClose: () => void;
  details: StoryDetails;
  words: WaitWords;
  /** Newest first, only ones the user can see. */
  photos: StoryPhoto[];
  award?: StoryAward | null;
  myId: string;
  nameOf: (userId: string) => string | null;
};

const STYLES: { key: StoryStyle; name: string }[] = [{ key: 'full', name: 'Full photo' }, { key: 'print', name: 'Print' }];
const TAB_NAMES: Record<StoryFormat, string> = { one: 'One photo', several: 'Several', sticker: 'Sticker' };
const DESTINATIONS: { key: StoryDestination; label: string; Icon: typeof SnapIcon; color?: string }[] = [
  { key: 'snapchat', label: 'Snapchat', Icon: SnapIcon, color: '#FFFC00' },
  { key: 'instagram', label: 'Instagram', Icon: InstaIcon },
  { key: 'messages', label: 'Messages', Icon: ChatIcon, color: '#30D158' },
  { key: 'save', label: 'Save', Icon: SaveIcon, color: '#2A2A2A' },
  { key: 'more', label: 'More', Icon: MoreIcon, color: '#2A2A2A' },
];
const CARD_HEIGHT = 422.4;
const CARD_GAP = 16;
const LOAD_TIMEOUT_MS = 15000;

export default function ShareStoryModal(p: ShareStoryProps) {
  // A new key each time it opens resets every choice. The old screen stays
  // while the Modal slides away.
  const opens = useRef(0);
  const wasVisible = useRef(false);
  if (p.visible && !wasVisible.current) opens.current += 1;
  wasVisible.current = p.visible;

  return (
    <Modal visible={p.visible} animationType="slide" statusBarTranslucent onRequestClose={p.onClose}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <ShareScreen key={opens.current} {...p} />
        {/* The app's own toasts are behind this Modal. */}
        {p.visible && <ToastHost />}
      </SafeAreaProvider>
    </Modal>
  );
}

function ShareScreen({ visible, onClose, details, words, photos, award, myId, nameOf }: ShareStoryProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [format, setFormat] = useState<StoryFormat>('one');
  const [style, setStyle] = useState<StoryStyle>('full');
  const [picks, setPicks] = useState(() => {
    const ids = defaultPicks(photos, myId);
    const first = award?.photoId;
    return first ? [first, ...ids.filter(id => id !== first)].slice(0, 4) : ids;
  });
  const [picking, setPicking] = useState(false);
  const [cardHeight, setCardHeight] = useState(CARD_HEIGHT);
  const [attempt, setAttempt] = useState(0);
  const [readyKey, setReadyKey] = useState('');
  const [failedKey, setFailedKey] = useState('');
  const [active, setActive] = useState<StoryDestination | null>(null);
  const pager = useRef<ScrollView>(null);
  const shot = useRef<ViewShotRef>(null);
  const locked = useRef(false); // a destination was tapped: ignore further taps
  const sending = useRef(false);
  const alive = useRef(visible);
  alive.current = visible;

  const byId = (ids: string[]) => ids.flatMap(id => photos.find(x => x.id === id) ?? []);
  let selected = byId(picks);
  // A picked photo can be deleted or blocked while this is open.
  if (selected.length < Math.min(format === 'several' ? 2 : 1, photos.length)) selected = byId(defaultPicks(photos, myId));

  const exportKey = [style, format, selected.slice(0, format === 'several' ? 4 : 1).map(x => x.id), attempt].join(':');
  const ready = readyKey === exportKey;
  const failed = failedKey === exportKey;

  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setFailedKey(exportKey), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [exportKey, ready]);

  // A tap still waiting for photos is dropped if they fail, what it would send
  // changes, or the screen closes.
  useEffect(() => {
    if (sending.current) return;
    locked.current = false;
    setActive(null);
  }, [exportKey, failed, visible]);

  useEffect(() => {
    if (!active || !ready || failed || !visible || !locked.current || sending.current) return;
    sending.current = true;
    send(active);
  }, [active, ready]);

  async function send(to: StoryDestination) {
    try {
      const uri = await shot.current!.capture();
      if (!alive.current) return;
      const result = await sendStory(to, { uri, kind: format === 'sticker' ? 'sticker' : 'card' });
      if (result === 'saved') toast.show('Saved to your photos');
      else if (result === 'denied') toast.error('Enable Photos access in Settings to save this.');
    } catch (err) {
      reportError(err, { where: `ShareStory.${to}` });
      toast.error("Couldn't share that. Try again.");
    } finally {
      sending.current = false;
      locked.current = false;
      setActive(null);
    }
  }

  function tapDestination(to: StoryDestination) {
    if (locked.current || failed) return;
    locked.current = true;
    setActive(to);
  }

  const cardWidth = cardHeight * (9 / 16);
  const step = cardWidth + CARD_GAP;
  const side = (width - cardWidth) / 2;
  const styleIndex = STYLES.findIndex(s => s.key === style);

  const showStyle = (i: number) => {
    const next = STYLES[Math.max(0, Math.min(STYLES.length - 1, i))].key;
    if (next === style) return;
    haptics.selection();
    setStyle(next);
  };
  // Swipes report through onScroll; so does this, once it gets past halfway.
  const goTo = (i: number) => pager.current?.scrollTo({ x: i * step, animated: true });
  const stepStyle = (i: number) => { showStyle(i); goTo(Math.max(0, Math.min(STYLES.length - 1, i))); };

  const cardProps = { format, details, words, award, photos: selected };
  const Exported = format === 'sticker' ? StorySticker : StoryCard;
  const stickerOnly = format === 'sticker' && style === 'full';
  const reminder = reminderFor(photosShown(style, format, award ?? null, selected), myId, nameOf)
    ?? (format === 'sticker' && style === 'print' ? 'Only the sticker is shared, so it goes on your own photo.' : null);

  return (
    <View style={styles.screen}>
      {/* The full-size copy that gets captured. It sits under the background:
          off screen it can capture blank. */}
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <ViewShot
          ref={shot}
          style={styles.export}
          options={format === 'sticker' ? { format: 'png', result: 'tmpfile' } : { format: 'jpg', quality: 0.95, result: 'tmpfile' }}
        >
          <Exported
            key={exportKey}
            {...cardProps}
            style={style}
            width={1080 / PixelRatio.get()}
            onReady={() => setReadyKey(exportKey)}
            onError={() => setFailedKey(exportKey)}
          />
        </ViewShot>
      </View>

      <View style={[styles.content, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.header}>
          <Pressable style={styles.close} onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <CloseIcon />
          </Pressable>
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={1.3}>Share</Text>
        </View>

        {!award && (
          <View style={styles.tabs}>
            {formatsFor(photos.length).map(f => (
              <Pressable
                key={f}
                style={[styles.tab, f === format && styles.tabOn]}
                onPress={() => { if (f !== format) { haptics.selection(); setFormat(f); } }}
                hitSlop={{ top: 6, bottom: 6 }}
                accessibilityRole="tab"
                accessibilityState={{ selected: f === format }}
              >
                <Text style={[styles.tabText, f === format && styles.tabTextOn]} numberOfLines={1} maxFontSizeMultiplier={1.3}>{TAB_NAMES[f]}</Text>
              </Pressable>
            ))}
          </View>
        )}

        {/* The one flexible part: it takes what is left, up to the drawn size. */}
        <View style={styles.preview} onLayout={e => setCardHeight(Math.min(CARD_HEIGHT, e.nativeEvent.layout.height))}>
          <ScrollView
            testID="story-pager"
            ref={pager}
            horizontal
            style={{ flexGrow: 0, height: cardHeight }}
            contentContainerStyle={{ paddingHorizontal: side, gap: CARD_GAP }}
            snapToInterval={step}
            decelerationRate="fast"
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={e => showStyle(Math.round(e.nativeEvent.contentOffset.x / step))}
          >
            {STYLES.map((s, i) => (
              <Pressable key={s.key} style={[styles.card, { width: cardWidth, height: cardHeight }]} onPress={() => goTo(i)} accessible={false}>
                <StoryCard key={attempt} {...cardProps} style={s.key} width={cardWidth} />
              </Pressable>
            ))}
          </ScrollView>
          {failed && (
            <View style={[styles.card, styles.failed, { left: side, width: cardWidth, height: cardHeight }]}>
              <Text style={styles.failedText} maxFontSizeMultiplier={1.3}>Couldn't load this photo.</Text>
              <PressableScale style={styles.retry} onPress={() => setAttempt(a => a + 1)} hitSlop={4} accessibilityRole="button" accessibilityLabel="Try again">
                <Text style={styles.retryText} maxFontSizeMultiplier={1.3}>Try again</Text>
              </PressableScale>
            </View>
          )}
        </View>

        <Text
          style={styles.styleName}
          maxFontSizeMultiplier={1.3}
          accessibilityRole="adjustable"
          accessibilityLabel="Card style"
          accessibilityValue={{ text: STYLES[styleIndex].name }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={e => stepStyle(styleIndex + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
          accessible
        >
          {STYLES[styleIndex].name}
        </Text>
        <Pressable style={styles.dots} onPress={() => goTo(1 - styleIndex)} hitSlop={14} accessible={false}>
          {STYLES.map(s => <View key={s.key} style={[styles.dot, s.key === style && styles.dotOn]} />)}
        </Pressable>

        <View style={styles.chooseSlot}>
          {stickerOnly ? (
            <Text style={styles.note} maxFontSizeMultiplier={1.3}>Goes on top of your own photo or video</Text>
          ) : photos.length > 1 ? (
            <PressableScale style={styles.choose} onPress={() => setPicking(true)} accessibilityRole="button">
              <Text style={styles.chooseText} numberOfLines={1} maxFontSizeMultiplier={1.3}>
                {format === 'several' ? 'Choose photos' : 'Choose a different photo'}
              </Text>
            </PressableScale>
          ) : null}
        </View>

        <View style={styles.reminderSlot}>
          {reminder && <Text style={styles.reminder} numberOfLines={2} maxFontSizeMultiplier={1.3}>{reminder}</Text>}
        </View>

        <View style={styles.spacer} />
        <View style={styles.destinations}>
          {DESTINATIONS.map(({ key, label, Icon, color }) => {
            const off = failed || (!!active && active !== key);
            const glyph = active === key
              ? <ActivityIndicator color={key === 'snapchat' ? '#0A0A0A' : '#FFFFFF'} />
              : <Icon />;
            return (
              <PressableScale
                key={key}
                style={[styles.destination, off && styles.off]}
                onPress={() => tapDestination(key)}
                disabled={off}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ disabled: off, busy: active === key }}
              >
                {color ? (
                  <View style={[styles.circle, { backgroundColor: color }]}>{glyph}</View>
                ) : (
                  <LinearGradient
                    style={styles.circle}
                    colors={['rgb(250,153,51)', 'rgb(222,41,122)', 'rgb(130,51,176)']}
                    locations={[0.14, 0.5, 0.86]}
                    start={{ x: 0, y: 1 }}
                    end={{ x: 1, y: 0 }}
                  >
                    {glyph}
                  </LinearGradient>
                )}
                <Text style={styles.destinationText} numberOfLines={1} maxFontSizeMultiplier={1.3}>{label}</Text>
              </PressableScale>
            );
          })}
        </View>
        <View style={styles.spacer} />
      </View>

      <StoryPhotoPicker
        visible={picking && visible}
        multiple={format === 'several'}
        photos={photos}
        selected={selected.map(x => x.id)}
        onClose={() => setPicking(false)}
        onPick={ids => {
          // One photo moves to the front and keeps the rest for Several.
          setPicks(format === 'several' ? ids : [ids[0], ...picks.filter(id => id !== ids[0])].slice(0, 4));
          setPicking(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0A0A0A' },
  export: { position: 'absolute', left: 0, top: 0 },
  content: { ...StyleSheet.absoluteFillObject, backgroundColor: '#0A0A0A' },
  header: { height: 24, justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  close: { position: 'absolute', left: 20 },
  title: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  tabs: { flexDirection: 'row', height: 40, marginHorizontal: 24, marginBottom: 14, padding: 4, borderRadius: 12, backgroundColor: '#1A1A1A' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  tabOn: { backgroundColor: '#FFFFFF' },
  tabText: { fontSize: 14, fontWeight: '600', color: '#B0B0B0' },
  tabTextOn: { color: '#0A0A0A' },
  // Grows far faster than the spacers, which get the space once it is full size.
  preview: { flexGrow: 1000, flexShrink: 1, flexBasis: 0, maxHeight: CARD_HEIGHT },
  spacer: { flexGrow: 1 },
  card: { borderRadius: 16, overflow: 'hidden' },
  failed: { position: 'absolute', top: 0, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 16, backgroundColor: '#1A1A1A' },
  failedText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF', textAlign: 'center' },
  retry: { backgroundColor: '#2A2A2A', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10 },
  retryText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  styleName: { marginTop: 8, fontSize: 15, fontWeight: '600', color: '#FFFFFF', textAlign: 'center' },
  dots: { flexDirection: 'row', alignSelf: 'center', gap: 6, marginTop: 8, marginBottom: 12 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#555555' },
  dotOn: { backgroundColor: '#FFFFFF' },
  chooseSlot: { height: 50, marginHorizontal: 24, justifyContent: 'center' },
  choose: { height: 50, borderRadius: 16, backgroundColor: '#1A1A1A', alignItems: 'center', justifyContent: 'center' },
  chooseText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  note: { fontSize: 14, fontWeight: '500', color: '#888888', textAlign: 'center' },
  reminderSlot: { height: 32, marginHorizontal: 48, marginVertical: 4, justifyContent: 'center' },
  reminder: { fontSize: 12, fontWeight: '500', color: '#B0B0B0', textAlign: 'center' },
  destinations: { flexDirection: 'row', justifyContent: 'center' },
  destination: { width: 70, alignItems: 'center', gap: 6 },
  off: { opacity: 0.4 },
  circle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  destinationText: { fontSize: 12, fontWeight: '500', color: '#FFFFFF' },
});
