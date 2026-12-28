import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../capsule/AwardsParts';
import { Close } from '../capsule/CapsuleIcons';
import type { MediaItem } from '../capsule/MediaViewer';
import { ReactionsBar, useReactions } from '../capsule/Reactions';
import { useAfterClose } from '../capsule/SheetAfterClose';
import type { MainAction } from '../../lib/capsuleScreen';
import { haptics } from '../../lib/haptics';
import { reduceMotion } from '../../lib/motion';
import {
  countLabel, daySpan, endLine, endTitle, memoriesLabel, momentLabel, momentOf,
  nextPage, pageAfterChange, prevPage, TITLE,
} from '../../lib/relive';
import { shouldMountVideoPlayer } from '../../lib/viewerWindow';
import ReliveEndPage from './ReliveEndPage';
import ReliveSlide from './ReliveSlide';
import ReliveTitlePage from './ReliveTitlePage';
import { Muted, Sound } from './ReliveIcons';

/** Relive it: an opened capsule played full screen, one tap at a time. */

type Props = {
  visible: boolean;
  /** From playbackOrder. */
  items: MediaItem[];
  startPage: number;
  title: string;
  waitLine: string;
  cover: { url: string; cacheKey?: string } | null;
  colors: readonly [string, string, ...string[]];
  people: { id: string; name: string; avatarUrl: string | null }[];
  currentUserId: string;
  endAction: MainAction | null;
  canShareStory: boolean;
  onPage: (page: number) => void;
  onClose: () => void;
  onEndAction: () => void;
  onShareStory: () => void;
};

const TITLE_KEY = 'title-page';
const END_KEY = 'end-page';
const FADE_MS = 180;

/**
 * One page in the stack. The current one is on top and fades in over the one it
 * replaced, which stays solid under it; the rest wait underneath.
 */
function Layer({ current, under, fades, interactive, children }: {
  current: boolean; under: boolean; fades: boolean; interactive?: boolean; children: React.ReactNode;
}) {
  // A new value each time the page becomes or stops being current, so it is
  // already 0 at its first paint and no half-finished fade survives fast taps.
  const opacity = useMemo(() => new Animated.Value(current && fades && !reduceMotion() ? 0 : 1), [current]);
  useEffect(() => {
    // Every value goes through the native driver, so none leaves a stale opacity behind.
    const anim = Animated.timing(opacity, { toValue: 1, duration: current && !reduceMotion() ? FADE_MS : 0, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [opacity]);
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity, zIndex: current ? 2 : under ? 1 : 0 }]}
      pointerEvents={current && interactive ? 'auto' : 'none'}
      accessibilityElementsHidden={!current}
      importantForAccessibility={current ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </Animated.View>
  );
}

function Player(props: Props & { onLeaveThen: (run: () => void) => void }) {
  const { visible, items, title, people, currentUserId, onClose, onPage } = props;
  const insets = useSafeAreaInsets();
  const count = items.length;
  const keyOf = (page: number) => (page === TITLE ? TITLE_KEY : page >= items.length ? END_KEY : items[page].id);

  const [nav, setNav] = useState(() => {
    const page = Math.max(TITLE, Math.min(props.startPage, count));
    return { page, key: count ? keyOf(page) : TITLE_KEY, from: null as string | null };
  });
  const [muted, setMuted] = useState(false);
  const [picker, setPicker] = useState(false);
  const [held, setHeld] = useState(false);
  const { reactions, addReaction, removeReaction } = useReactions(items);

  // `items` can be replaced while playing: follow what is on screen by id. Done
  // while rendering, so another photo is never painted in between.
  const found = count === 0 ? null
    : nav.key === TITLE_KEY ? TITLE
    : nav.key === END_KEY ? count
    : pageAfterChange(nav.page, nav.key, items);
  const gone = found === null;
  const page = found ?? nav.page;
  const key = gone ? nav.key : keyOf(page);
  if (!gone && (page !== nav.page || key !== nav.key)) setNav({ page, key, from: nav.from });

  const onTitle = key === TITLE_KEY;
  const onEnd = key === END_KEY;
  const item = !gone && !onTitle && !onEnd ? items[page] : null;

  function go(to: (page: number) => number) {
    setNav(n => {
      const next = to(n.page);
      return next === n.page ? n : { page: next, key: keyOf(next), from: n.key };
    });
    setPicker(false);
    setHeld(false);
  }
  const forward = () => (picker ? setPicker(false) : go(p => nextPage(p, count)));
  const back = () => (picker ? setPicker(false) : go(prevPage));

  useEffect(() => { if (gone && visible) onClose(); }, [gone]);
  useEffect(() => { if (!gone) onPage(page); }, [page]);
  useEffect(() => { if (onEnd) haptics.success(); }, [onEnd]);

  // What is mounted: the current item and its neighbours, the first one behind
  // the title page and the last one behind the end page.
  const centre = gone ? -1 : Math.max(0, Math.min(page, count - 1));
  const radius = item ? 1 : 0;
  const near = items
    .map((it, index) => ({ it, index }))
    .slice(Math.max(0, centre - radius), centre + radius + 1);

  const uploader = item ? people.find(p => p.id === item.uploader_id) ?? null : null;
  const name = uploader?.name ?? 'Someone';
  const time = item ? momentLabel(momentOf(item), items) : '';
  const isVideo = item?.mediaType === 'video';
  const rowBottom = insets.bottom + 12;

  // A hold pauses and is never a tap; onPressOut also covers a finger that
  // slides off or a touch that is taken away.
  const zone = {
    delayLongPress: 200,
    onLongPress: () => setHeld(true),
    onPressOut: () => setHeld(false),
    accessibilityRole: 'button' as const,
  };

  return (
    <View style={styles.root}>
      {near.map(({ it, index }) => (
        <Layer key={it.id} current={it.id === key} under={it.id === nav.from} fades={nav.from !== null}>
          <ReliveSlide
            item={it}
            current={visible && it.id === key}
            paused={held}
            muted={muted}
            player={shouldMountVideoPlayer(index, centre)}
          />
        </Layer>
      ))}
      {(onTitle || nav.from === TITLE_KEY) && !gone && (
        <Layer key={TITLE_KEY} current={onTitle} under={nav.from === TITLE_KEY} fades={nav.from !== null}>
          <ReliveTitlePage
            title={title}
            waitLine={props.waitLine}
            dates={`${daySpan(items, Date.now())}, ${memoriesLabel(count)}`}
            cover={props.cover}
            colors={props.colors}
            people={people}
          />
        </Layer>
      )}
      {(onEnd || nav.from === END_KEY) && !gone && (
        <Layer key={END_KEY} current={onEnd} under={nav.from === END_KEY} fades={nav.from !== null} interactive>
          <ReliveEndPage
            items={items}
            heading={endTitle(count)}
            line={endLine(items, title)}
            endAction={props.endAction}
            canShareStory={props.canShareStory}
            onEndAction={() => props.onLeaveThen(props.onEndAction)}
            onShareStory={() => props.onLeaveThen(props.onShareStory)}
            onReplay={() => go(() => TITLE)}
          />
        </Layer>
      )}

      {onTitle && !gone && (
        <Pressable
          style={styles.zones}
          {...zone}
          accessibilityLabel="Start"
          onPress={() => go(p => nextPage(p, count))}
        />
      )}
      {item && (
        <View style={[styles.zones, styles.row]}>
          <Pressable style={styles.backZone} {...zone} accessibilityLabel="Back" onPress={back} />
          <Pressable style={styles.nextZone} {...zone} accessibilityLabel="Next" onPress={forward} />
        </View>
      )}

      {item && (
        <View style={styles.chrome} pointerEvents="box-none">
          <View style={[styles.track, { top: insets.top + 6 }]} pointerEvents="none">
            <View testID="relive-progress" style={[styles.fill, { width: `${((page + 1) / count) * 100}%` }]} />
          </View>
          <View
            style={[styles.header, { top: insets.top + 21 }]}
            pointerEvents="none"
            accessible
            accessibilityLabel={`${isVideo ? 'Video' : 'Photo'} by ${name}, ${time}, ${countLabel(page, count)}`}
          >
            <Avatar member={uploader} size={36} fontSize={15} style={styles.face} />
            <View style={styles.who}>
              <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1}>{name}</Text>
              <Text style={styles.time} numberOfLines={1} maxFontSizeMultiplier={1}>{time}</Text>
            </View>
            <Text style={styles.count} maxFontSizeMultiplier={1}>{countLabel(page, count)}</Text>
          </View>
          <View style={[styles.bottom, { bottom: rowBottom }]} pointerEvents="box-none">
            {item.caption ? (
              <View pointerEvents="none">
                <Text style={styles.caption} maxFontSizeMultiplier={1.3}>{item.caption}</Text>
              </View>
            ) : null}
            {/* Room for the sound button. The picker is out of the layout, so it is not narrowed. */}
            <View style={isVideo ? styles.besideSound : undefined} pointerEvents="box-none">
              <ReactionsBar
                key={item.id}
                mediaId={item.id}
                reactions={reactions}
                currentUserId={currentUserId}
                onAdd={addReaction}
                onRemove={removeReaction}
                pickerOpen={picker}
                onPickerOpen={setPicker}
              />
            </View>
          </View>
          {isVideo && (
            <Pressable
              style={[styles.sound, { bottom: rowBottom - 3 }]}
              hitSlop={2}
              onPress={() => setMuted(m => !m)}
              accessibilityRole="button"
              accessibilityLabel={muted ? 'Unmute' : 'Mute'}
            >
              {muted ? <Muted size={20} /> : <Sound size={20} />}
            </Pressable>
          )}
        </View>
      )}

      <Pressable
        style={[styles.close, { top: insets.top + 17 }]}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close"
      >
        <Close size={22} color="#FFFFFF" />
      </Pressable>
    </View>
  );
}

export default function RelivePlayer(props: Props) {
  // A new player for each opening, so page, sound and picker start over. The
  // Modal itself stays mounted, to report its dismissal.
  const [opening, setOpening] = useState(0);
  const wasVisible = useRef(props.visible);
  if (props.visible !== wasVisible.current) {
    wasVisible.current = props.visible;
    if (props.visible) setOpening(n => n + 1);
  }
  const { closeThen, flush } = useAfterClose(props.onClose);

  // `transparent` is load-bearing: RN's Modal root is otherwise opaque white.
  return (
    <Modal
      testID="relive-player"
      visible={props.visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={props.onClose}
      onDismiss={flush}
    >
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <Player key={opening} {...props} onLeaveThen={closeThen} />
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  zones: { ...StyleSheet.absoluteFillObject, zIndex: 3 },
  row: { flexDirection: 'row' },
  backZone: { flex: 1 },
  nextZone: { flex: 2 },
  chrome: { ...StyleSheet.absoluteFillObject, zIndex: 4 },
  track: { position: 'absolute', left: 16, right: 16, height: 3, borderRadius: 1.5, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  fill: { height: 3, backgroundColor: '#FFFFFF' },
  // Ends 8 left of the close button (44 wide, 12 from the edge).
  header: { position: 'absolute', left: 16, right: 64, height: 36, flexDirection: 'row', alignItems: 'center' },
  face: { overflow: 'hidden' },
  who: { flex: 1, marginLeft: 10, marginRight: 8 },
  name: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  time: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '500', marginTop: 1 },
  count: { color: 'rgba(255,255,255,0.85)', fontSize: 13, fontWeight: '600' },
  bottom: { position: 'absolute', left: 16, right: 16, gap: 14 },
  caption: { color: '#FFFFFF', fontSize: 17, lineHeight: 22, fontWeight: '600' },
  besideSound: { marginRight: 52 },
  sound: { position: 'absolute', right: 16, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)' },
  close: { position: 'absolute', right: 12, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: 'rgba(10,10,10,0.6)', zIndex: 5 },
});
