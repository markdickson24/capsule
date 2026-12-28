import React from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { JoinError, JoinPill } from './join/JoinCard';
import PressableScale from './PressableScale';
import SkeletonBox from './Skeleton';
import { Camera, ImageIcon, Lock } from './capsule/CapsuleIcons';
import { Eye } from './entry/EntryIcons';
import { useTheme } from '../context/ThemeContext';
import { sessionStore } from '../lib/sessionStore';
import { navigationRef } from '../lib/navigationRef';
import { haptics } from '../lib/haptics';
import { MAX_FONT_SCALE } from '../lib/uiTokens';
import { fetchGroupPreview, joinGroup, GroupPreview } from '../lib/joinGroup';
import { GROUP_LOOKUP_ERRORS, joinRows, peopleLine } from '../lib/groupJoinCopy';
import { deviceTimeZone } from '../lib/groupSchedule';
import { paletteFor } from '../lib/homeCapsules';
import { LookupError } from '../lib/joinPreview';

// Same rule as JoinCapsuleConfirm: opening a link or scanning a code only shows
// this sheet. join_group runs from the Join tap and nowhere else.
//
// The sheet itself is JoinCapsuleConfirmHost's, so only one of the two can be up.

export type JoinGroupState = {
  /** The code being looked up or shown; null when this sheet is out of the way. */
  code: string | null;
  visible: boolean;
  preview: GroupPreview | null;
  /** Why there is no preview. */
  failure: LookupError | null;
  joining: boolean;
  /** Why the tap didn't join. */
  refused: 'full' | 'removed' | 'failed' | null;
};

const INITIAL_STATE: JoinGroupState = {
  code: null, visible: false, preview: null, failure: null, joining: false, refused: null,
};

/** A lookup slower than this gets a skeleton, so the tap doesn't look ignored. */
const SKELETON_AFTER_MS = 500;

const FAILED_MESSAGE = "Couldn't join. Try again.";

let state = INITIAL_STATE;
let open = openGroup;
const listeners = new Set<() => void>();

// A slow answer for an earlier link must not swap the card under a finger.
let latestRequest = 0;

function setState(patch: Partial<JoinGroupState>) {
  state = { ...state, ...patch };
  listeners.forEach(fn => fn());
}

function openGroup(groupId: string) {
  if (navigationRef.isReady()) (navigationRef as any).navigate('GroupDetail', { groupId });
  else setTimeout(() => openGroup(groupId), 100);
}

function goToGroup(groupId: string) {
  const go = open;
  joinGroupConfirm.hide();
  go(groupId);
}

export const joinGroupConfirm = {
  /** `onOpen` replaces the default navigation to the group. */
  async request(code: string, onOpen: (groupId: string) => void = openGroup) {
    const request = ++latestRequest;
    open = onOpen;
    // Nothing opens yet: a member goes straight to the group. A sheet already
    // up stays up.
    setState({ ...INITIAL_STATE, code, visible: state.visible });
    const slow = setTimeout(() => { if (request === latestRequest) setState({ visible: true }); }, SKELETON_AFTER_MS);
    try {
      const preview = await fetchGroupPreview(code);
      if (request !== latestRequest) return;
      if (preview?.alreadyMember) goToGroup(preview.groupId);
      else setState(preview ? { visible: true, preview } : { visible: true, failure: GROUP_LOOKUP_ERRORS.notFound });
    } catch {
      if (request !== latestRequest) return;
      setState({ visible: true, failure: GROUP_LOOKUP_ERRORS.connection });
    } finally {
      clearTimeout(slow);
    }
  },

  /** The same lookup again. The code stays set, so nobody sees the sheet close. */
  retry() {
    if (state.code) joinGroupConfirm.request(state.code, open);
  },

  async accept() {
    const { code, preview, joining } = state;
    if (!code || !preview || joining) return;
    // The sheet can outlive the session it was opened under.
    if (!sessionStore.get()) {
      joinGroupConfirm.hide();
      return;
    }
    const request = latestRequest;
    setState({ joining: true, refused: null });
    const { status, groupId } = await joinGroup(code);
    if (request !== latestRequest) return;
    if (status === 'joined' || status === 'already') {
      haptics.success();
      goToGroup(groupId ?? preview.groupId);
    } else if (status === 'not_found') {
      setState({ joining: false, preview: null, failure: GROUP_LOOKUP_ERRORS.notFound });
    } else {
      setState({ joining: false, refused: status });
      if (status === 'failed') AccessibilityInfo.announceForAccessibility(FAILED_MESSAGE);
    }
  },

  hide() {
    latestRequest++;
    setState(INITIAL_STATE);
  },

  get(): JoinGroupState {
    return state;
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

/** A lookup with no card to show. `onRetry` only where asking again can help. */
export function LookupFailure({ failure, onClose, onRetry }: {
  failure: LookupError;
  onClose: () => void;
  onRetry?: () => void;
}) {
  return (
    <View style={styles.failure} accessibilityLiveRegion="polite">
      <Text style={styles.failureTitle} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>{failure.title}</Text>
      <Text style={styles.failureSub} maxFontSizeMultiplier={MAX_FONT_SCALE}>{failure.sub}</Text>
      <View style={styles.close}>
        {onRetry ? (
          <View style={styles.retry}>
            <JoinPill label="Try again" onPress={onRetry} />
            <PressableScale style={styles.textButton} onPress={onClose} accessibilityRole="button">
              <Text style={styles.textButtonLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>Close</Text>
            </PressableScale>
          </View>
        ) : (
          <JoinPill label="Close" onPress={onClose} />
        )}
      </View>
    </View>
  );
}

const ROW_ICONS = { camera: Camera, lock: Lock, photo: ImageIcon };

/** The sheet's contents for a group. */
export function JoinGroupBody({ state: { preview, failure, joining, refused } }: { state: JoinGroupState }) {
  const { accentColor } = useTheme();

  if (failure) {
    return (
      <LookupFailure
        failure={failure}
        onClose={joinGroupConfirm.hide}
        onRetry={failure === GROUP_LOOKUP_ERRORS.connection ? joinGroupConfirm.retry : undefined}
      />
    );
  }
  if (!preview) {
    return (
      <View accessible accessibilityLabel="Looking up group…">
        <SkeletonBox height={280} borderRadius={22} />
      </View>
    );
  }

  const full = preview.isFull || refused === 'full';
  const blocked = refused === 'removed' ? 'You can’t join this group.'
    : full ? `${preview.name} is full right now.`
    : null;

  return (
    <View>
      <LinearGradient colors={paletteFor(preview.groupId).hero} style={styles.mark}>
        <Text style={styles.initial} maxFontSizeMultiplier={1}>{Array.from(preview.name)[0]?.toUpperCase()}</Text>
      </LinearGradient>
      <Text style={styles.title} accessibilityRole="header" accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {blocked ?? `Join ${preview.name}?`}
      </Text>
      <Text style={styles.people} maxFontSizeMultiplier={MAX_FONT_SCALE}>{peopleLine(preview.memberCount)}</Text>

      {blocked ? (
        <View style={styles.close}>
          <JoinPill label="Close" onPress={joinGroupConfirm.hide} />
        </View>
      ) : (
        <>
          <View style={styles.rows}>
            {joinRows(preview, Date.now(), deviceTimeZone()).map(row => {
              const Icon = ROW_ICONS[row.icon];
              return (
                <View key={row.icon} style={styles.row}>
                  <Icon size={22} color={accentColor} />
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>{row.title}</Text>
                    <Text style={styles.rowSub} maxFontSizeMultiplier={MAX_FONT_SCALE}>{row.sub}</Text>
                  </View>
                </View>
              );
            })}
          </View>
          {preview.earlyLook ? (
            <View style={styles.early}>
              <Eye size={16} color="#888888" />
              <Text style={styles.earlyText} maxFontSizeMultiplier={MAX_FONT_SCALE}>The owner can see photos early to keep things safe.</Text>
            </View>
          ) : null}
          {refused === 'failed' ? <JoinError message={FAILED_MESSAGE} /> : null}
          <View style={styles.buttons}>
            <JoinPill label="Join group" onPress={joinGroupConfirm.accept} busy={joining} disabled={joining} />
            <PressableScale
              style={styles.textButton}
              onPress={joinGroupConfirm.hide}
              disabled={joining}
              accessibilityRole="button"
              accessibilityState={{ disabled: joining }}
            >
              <Text style={styles.textButtonLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>Not now</Text>
            </PressableScale>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { alignSelf: 'center', width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 26, fontWeight: '700', color: '#FFFFFF' },
  title: { marginTop: 14, textAlign: 'center', fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.4, color: '#FFFFFF' },
  people: { marginTop: 4, textAlign: 'center', fontSize: 15, fontWeight: '600', color: '#888888' },
  rows: { marginTop: 20, padding: 16, gap: 16, borderRadius: 20, backgroundColor: '#222222' },
  row: { flexDirection: 'row', gap: 14 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  rowSub: { fontSize: 14, lineHeight: 19, fontWeight: '500', color: '#888888' },
  early: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 14, paddingHorizontal: 4 },
  earlyText: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: '500', color: '#888888' },
  buttons: { marginTop: 16, gap: 6 },
  textButton: { height: 48, alignItems: 'center', justifyContent: 'center' },
  textButtonLabel: { fontSize: 16, fontWeight: '600', color: '#888888' },
  failure: { paddingHorizontal: 4 },
  failureTitle: { fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: -0.33, color: '#FFFFFF' },
  failureSub: { marginTop: 9, fontSize: 15, lineHeight: 21, fontWeight: '500', color: '#888888' },
  close: { marginTop: 24 },
  retry: { gap: 6 },
});
