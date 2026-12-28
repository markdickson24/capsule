import React, { useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Sheet, { SheetClose } from './Sheet';
import PressableScale from '../PressableScale';
import LoadingBrand from '../LoadingBrand';
import RetryPrompt from '../RetryPrompt';
import { useTheme } from '../../context/ThemeContext';
import { springTo } from '../../lib/motion';
import { haptics } from '../../lib/haptics';
import { closingSubtitle, votedProgress } from '../../lib/awardsPhase';
import type { CategoryUI } from '../../lib/awardsData';
import type { CapsuleAwards, useCapsuleAwards } from '../../hooks/useCapsuleAwards';
import { ArrowUp, Check, ChevronLeft, PlusIcon } from './CapsuleIcons';
import { Avatar, Divider, Empty, Thumb, TrophyCircle, styles as shared } from './AwardsParts';
import MainButton from '../MainButton';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import AwardsVote from './AwardsVote';
import AwardsSuggest from './AwardsSuggest';
import AwardsWinners from './AwardsWinners';
import type { StoryAward } from '../../lib/storyShare';

export type AwardsMember = { id: string; name: string; avatarUrl: string | null };
/** `cacheKey` is the thumbnail's (`<storage_key>:thumb|full`), as in the grid. */
export type AwardsPhoto = { id: string; uploaderId: string; url: string; thumbUrl: string; cacheKey: string; isVideo: boolean };

/** The page pushed over the list. `key` remounts it on each push. */
type Page = { key: number; categoryId: string | null /* null = suggest */ };

export default function AwardsSheet({ visible, onClose, awards, closesAt, members, photos, onOpenPhoto, onShareAward, overlay }: {
  visible: boolean; onClose(): void; awards: ReturnType<typeof useCapsuleAwards>;
  capsuleId: string; closesAt: string | null; members: AwardsMember[]; photos: AwardsPhoto[];
  /** A winning photo was tapped; the screen renders its viewer into `overlay`. */
  onOpenPhoto(mediaId: string): void; overlay?: React.ReactNode;
  /** An award I won; absent hides the share buttons. */
  onShareAward?(award: StoryAward): void;
}): React.JSX.Element {
  const { accentColor } = useTheme();
  const { width } = useWindowDimensions();
  const { phase, live, loading, loadFailed } = awards;

  const [page, setPage] = useState<Page | null>(null);
  const [pushed, setPushed] = useState(false);
  const suggesting = useRef(false);
  const slide = useRef(new Animated.Value(0)).current; // 0 list, 1 pushed page

  const category = page?.categoryId ? live.find(c => c.id === page.categoryId) ?? null : null;
  // Voting closing (or the category vanishing) under a pushed page drops back to the list.
  const open = pushed && phase === 'voting' && !!page && (page.categoryId === null || !!category);

  const push = (categoryId: string | null) => {
    setPage(p => ({ key: (p?.key ?? 0) + 1, categoryId }));
    setPushed(true);
  };
  const back = () => {
    if (suggesting.current) return;
    Keyboard.dismiss();
    setPushed(false);
  };
  // Closing is never blocked: a swipe that didn't close would leave the sheet half down.
  const close = () => {
    Keyboard.dismiss();
    onClose();
  };

  useEffect(() => { springTo(slide, open ? 1 : 0, 'morph'); }, [open]);

  useEffect(() => {
    if (!visible) return;
    suggesting.current = false;
    setPushed(false);
    setPage(null);
    slide.setValue(0);
    awards.refresh(); // upvotes have no realtime
  }, [visible]);

  // Success haptic the first time winners are actually shown.
  const revealed = useRef(false);
  useEffect(() => {
    if (visible && phase === 'winners' && !loading && !revealed.current) {
      revealed.current = true;
      haptics.success();
    }
  }, [visible, phase, loading]);

  const listX = slide.interpolate({ inputRange: [0, 1], outputRange: [0, -width] });
  const pageX = slide.interpolate({ inputRange: [0, 1], outputRange: [width, 0] });
  const hidden = (yes: boolean) => ({
    pointerEvents: (yes ? 'none' : 'auto') as 'none' | 'auto',
    accessibilityElementsHidden: yes,
    importantForAccessibility: (yes ? 'no-hide-descendants' : 'auto') as 'no-hide-descendants' | 'auto',
  });

  const header = (
    <View>
      <Animated.View style={[styles.header, { transform: [{ translateX: listX }] }]} {...hidden(open)}>
        <Titles title={phase === 'winners' ? 'Winners' : 'Awards'} subtitle={closingSubtitle(phase, closesAt)} />
        <SheetClose onPress={close} />
      </Animated.View>
      {page && (
        <Animated.View style={[styles.header, styles.over, { transform: [{ translateX: pageX }] }]} {...hidden(!open)}>
          <PressableScale style={styles.back} onPress={back} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
            <ChevronLeft size={18} color="#FFFFFF" />
          </PressableScale>
          {page.categoryId === null ? (
            <Titles title="Suggest an award" />
          ) : (
            <Titles
              title={category?.label ?? ''}
              subtitle={category?.target_type === 'person' ? 'Pick who deserves it' : 'Pick the winning photo or video'}
            />
          )}
          <SheetClose onPress={close} />
        </Animated.View>
      )}
    </View>
  );

  let body: React.ReactNode;
  if (loading || loadFailed) {
    body = (
      <View style={styles.loading}>
        {loadFailed ? <RetryPrompt compact onRetry={awards.retry} /> : <LoadingBrand size="medium" color={accentColor} />}
      </View>
    );
  } else if (phase === 'counting') {
    body = (
      <Empty
        lead={<TrophyCircle size={88} iconSize={38} color={accentColor} />}
        title="Counting votes"
        body="Winners show up here in about a minute."
      />
    );
  } else if (phase === 'winners') {
    body = <AwardsWinners awards={awards} members={members} photos={photos} onOpenPhoto={onOpenPhoto} onShareAward={onShareAward} />;
  } else if (phase === 'none') {
    body = (
      <Empty
        title="No awards this time"
        body="No award got enough upvotes while voting was open."
      />
    );
  } else {
    body = <VotingList awards={awards} members={members} photos={photos} onVote={push} onSuggest={() => push(null)} />;
  }

  return (
    // Figma D4 hugs its content; every other state is the tall sheet.
    <Sheet visible={visible} onClose={close} tall={phase !== 'counting'} header={header} overlay={overlay}>
      {phase !== 'voting' ? body : (
        <View style={styles.pages}>
          <Animated.View style={[styles.fill, { transform: [{ translateX: listX }] }]} {...hidden(open)}>
            {body}
          </Animated.View>
          {page && (
            <Animated.View style={[styles.over, styles.bottom, { transform: [{ translateX: pageX }] }]} {...hidden(!open)}>
              {page.categoryId === null ? (
                <View style={styles.inset}>
                  <AwardsSuggest
                    key={page.key}
                    awards={awards}
                    onBusy={b => { suggesting.current = b; }}
                    onDone={() => { suggesting.current = false; back(); }}
                  />
                </View>
              ) : category ? (
                <AwardsVote key={page.key} category={category} awards={awards} members={members} photos={photos} onDone={back} />
              ) : null}
            </Animated.View>
          )}
        </View>
      )}
    </Sheet>
  );
}

function Titles({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={shared.text}>
      <Text
        style={styles.title}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        maxFontSizeMultiplier={1.3}
        accessibilityRole="header"
      >
        {title}
      </Text>
      {subtitle ? <Text style={shared.sub} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>{subtitle}</Text> : null}
    </View>
  );
}

/** D1. */
function VotingList({ awards, members, photos, onVote, onSuggest }: {
  awards: CapsuleAwards; members: AwardsMember[]; photos: AwardsPhoto[];
  onVote: (categoryId: string) => void; onSuggest: () => void;
}) {
  const { live, pending, threshold } = awards;
  return (
    <View style={[styles.fill, styles.inset, styles.list]}>
      <ScrollView style={styles.fill} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
        {live.length === 0 && pending.length === 0 ? (
          <Empty
            title="No awards yet"
            body={`Suggest one. Voting opens once ${threshold} ${threshold === 1 ? 'person upvotes' : 'people upvote'} it.`}
          />
        ) : null}
        {live.length > 0 && (
          <>
            <Progress live={live} />
            <View>
              {live.map((c, i) => (
                <View key={c.id}>
                  {i > 0 && <Divider />}
                  <LiveRow category={c} members={members} photos={photos} onPress={() => onVote(c.id)} />
                </View>
              ))}
            </View>
          </>
        )}
        {pending.length > 0 && (
          <>
            <Text style={styles.section} maxFontSizeMultiplier={MAX_FONT_SCALE}>Suggested</Text>
            <View>
              {pending.map((c, i) => (
                <View key={c.id}>
                  {i > 0 && <Divider />}
                  <PendingRow category={c} awards={awards} />
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
      <MainButton tone="secondary" label="Suggest an award" icon={<PlusIcon size={18} color="#FFFFFF" />} onPress={onSuggest} />
    </View>
  );
}

function Progress({ live }: { live: CategoryUI[] }) {
  const { accentColor } = useTheme();
  const { width } = useWindowDimensions();
  const { voted, total, text } = votedProgress(live);
  const track = width - 32;
  const fill = useRef(new Animated.Value(0)).current;
  useEffect(() => { springTo(fill, total ? voted / total : 0, 'enter'); }, [voted, total]);
  return (
    <View style={styles.progress}>
      <View style={styles.track}>
        <Animated.View
          style={[styles.trackFill, {
            width: track,
            backgroundColor: accentColor,
            transform: [{ translateX: fill.interpolate({ inputRange: [0, 1], outputRange: [-track, 0] }) }],
          }]}
        />
      </View>
      <Text style={shared.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>{text}</Text>
    </View>
  );
}

function LiveRow({ category, members, photos, onPress }: {
  category: CategoryUI; members: AwardsMember[]; photos: AwardsPhoto[]; onPress: () => void;
}) {
  const vote = category.my_vote;
  const person = vote?.target_user_id ? members.find(m => m.id === vote.target_user_id) ?? null : null;
  const photo = vote?.target_media_id ? photos.find(p => p.id === vote.target_media_id) ?? null : null;
  const noun = category.target_type === 'person' ? 'someone' : 'a photo or video';
  const sub = !vote ? `Pick ${noun}`
    : category.target_type === 'person' ? `You picked ${person?.name ?? 'someone'}`
    : `You picked ${photo ? `this ${photo.isVideo ? 'video' : 'photo'}` : noun}`;
  const action = vote ? 'Change' : 'Vote';
  return (
    <PressableScale
      style={[shared.row, styles.row]}
      scaleTo={0.98}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${category.label}. ${sub}. ${action}`}
    >
      {person ? <Avatar member={person} size={56} fontSize={22} /> : photo ? <Thumb photo={photo} size={56} /> : <TrophyCircle />}
      <View style={shared.text}>
        <Text style={shared.title} numberOfLines={2} maxFontSizeMultiplier={1.3}>{category.label}</Text>
        <Text style={shared.sub} numberOfLines={1} maxFontSizeMultiplier={1.3}>{sub}</Text>
      </View>
      <View style={[styles.pill, vote ? styles.pillChange : styles.pillVote]}>
        <Text style={[styles.pillText, !vote && styles.pillTextDark]} maxFontSizeMultiplier={1.3}>{action}</Text>
      </View>
    </PressableScale>
  );
}

function PendingRow({ category, awards }: { category: CategoryUI; awards: CapsuleAwards }) {
  const { accentColor, onAccentColor } = useTheme();
  const mine = category.i_upvoted;
  const color = mine ? onAccentColor : '#FFFFFF';
  const Icon = mine ? Check : ArrowUp;
  return (
    <View style={[shared.row, styles.row]}>
      <View style={shared.text}>
        <Text style={shared.title} numberOfLines={2} maxFontSizeMultiplier={1.3}>{category.label}</Text>
        <Text style={shared.sub} maxFontSizeMultiplier={1.3}>
          {category.upvote_count} of {awards.threshold} upvotes to open voting
        </Text>
      </View>
      <PressableScale
        style={[styles.pill, styles.upvote, { backgroundColor: mine ? accentColor : '#2A2A2A' }]}
        scaleTo={0.9}
        haptic={false}
        hitSlop={8}
        disabled={awards.busyIds.has(category.id)}
        onPress={() => awards.toggleUpvote(category)}
        accessibilityRole="button"
        accessibilityState={{ selected: mine }}
        accessibilityLabel={mine ? `Remove upvote for "${category.label}"` : `Upvote "${category.label}"`}
      >
        <Icon size={15} color={color} />
        <Text style={[styles.pillText, { color }]} maxFontSizeMultiplier={1.3}>{category.upvote_count}</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 49 },
  over: { position: 'absolute', top: 0, left: 0, right: 0 },
  bottom: { bottom: 0 },
  title: { color: '#FFFFFF', fontSize: 24, fontWeight: '800' },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center' },
  loading: { paddingVertical: 36, alignItems: 'center' },
  // Pages run edge to edge (the photo grid needs it); each insets itself.
  pages: { flex: 1, marginHorizontal: -16 },
  fill: { flex: 1 },
  inset: { flex: 1, paddingHorizontal: 16 },
  list: { gap: 16 },
  listContent: { gap: 16 },
  progress: { gap: 8 },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden' },
  trackFill: { height: 4, borderRadius: 2 },
  section: { color: '#888888', fontSize: 13, fontWeight: '600' },
  row: { paddingVertical: 12 },
  pill: { height: 36, borderRadius: 18, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  pillVote: { backgroundColor: '#FFFFFF' },
  pillChange: { backgroundColor: '#2A2A2A' },
  pillText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  pillTextDark: { color: '#0A0A0A' },
  upvote: { flexDirection: 'row', gap: 8, paddingHorizontal: 14 },
});
