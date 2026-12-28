import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import Sheet from './capsule/Sheet';
import { useOpeningHeld } from './brand/useOpeningHeld';
import { useSheetRetry } from '../hooks/useSheetRetry';
import JoinCard, { JoinButtons, JoinError } from './join/JoinCard';
import SkeletonBox from './Skeleton';
import { JoinGroupBody, LookupFailure, joinGroupConfirm } from './JoinGroupConfirm';
import { sessionStore } from '../lib/sessionStore';
import { navigationRef } from '../lib/navigationRef';
import { haptics } from '../lib/haptics';
import { toast } from '../lib/toast';
import { FULL_MESSAGE, fetchJoinPreview, joinCapsule } from '../lib/joinCapsule';
import { CARD, JoinPreview, LOOKUP_ERRORS, LookupError } from '../lib/joinPreview';

// Security fix (F6, CSRF): capsule://join/<id> is an unauthenticated custom
// scheme any web page or app can fire — Linking.addEventListener/getInitialURL
// in useDeepLinks.ts have no way to know a tap was user-intended vs.
// attacker-crafted. Opening the link must therefore be treated as
// navigation-to-a-preview, NOT as consent: no capsule_members INSERT/UPDATE
// runs until the user explicitly taps "Join capsule" here.
//
// Mirrors QRScannerScreen's join card: both use JoinCard for the look and
// src/lib/joinCapsule.ts for the preview, the three membership states
// (already_member / is_pending / neither) and the write.

type ConfirmState = {
  visible: boolean;
  /** The capsule asked about, for Try again. */
  id: string | null;
  loading: boolean;
  preview: JoinPreview | null;
  /** Why there is no preview. */
  failure: LookupError | null;
  joinError: { message: string; full: boolean } | null;
};

const INITIAL_STATE: ConfirmState = { visible: false, id: null, loading: false, preview: null, failure: null, joinError: null };

let state: ConfirmState = INITIAL_STATE;
const listeners = new Set<() => void>();

// A slow answer for an earlier link must not swap the card under a finger.
let latestRequest = 0;

function setState(patch: Partial<ConfirmState>) {
  state = { ...state, ...patch };
  listeners.forEach(fn => fn());
}

// Same "poll until ready" idiom useDeepLinks.ts uses elsewhere — the sheet
// can be dismissed/accepted before NavigationContainer has finished mounting
// (e.g. a cold-start deep link).
function navigateToCapsule(capsuleId: string) {
  function attempt() {
    if (navigationRef.isReady()) {
      (navigationRef as any).navigate('CapsuleDetail', { capsuleId });
    } else {
      setTimeout(attempt, 100);
    }
  }
  attempt();
}

/**
 * Global imperative API — the only entry point `useDeepLinks.ts` should use
 * for a `capsule://join/<id>` URL. Fetches the join preview and shows the
 * confirm sheet; performs NO membership write on its own.
 */
export const joinCapsuleConfirm = {
  async request(capsuleId: string) {
    joinGroupConfirm.hide();
    const request = ++latestRequest;
    setState({ ...INITIAL_STATE, visible: true, id: capsuleId, loading: true });
    try {
      const preview = await fetchJoinPreview(capsuleId);
      if (request !== latestRequest) return;
      setState(preview ? { loading: false, preview } : { loading: false, failure: LOOKUP_ERRORS.notFound });
    } catch {
      if (request !== latestRequest) return;
      setState({ loading: false, failure: LOOKUP_ERRORS.connection });
    }
  },

  hide() {
    latestRequest++;
    setState(INITIAL_STATE);
  },

  get(): ConfirmState {
    return state;
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

// A group link or scan takes the sheet over. One sheet for both: iOS won't
// present a second Modal while the first is still sliding away.
joinGroupConfirm.subscribe(() => {
  if (joinGroupConfirm.get().code) joinCapsuleConfirm.hide();
});

/**
 * Mounted once near the app root, alongside <ToastHost/> and <LimitSheetHost/>.
 * Also the sheet for joining a group (JoinGroupConfirm).
 */
export function JoinCapsuleConfirmHost() {
  const [local, setLocal] = useState(state);
  const [joining, setJoining] = useState(false);
  const joinLock = useRef(false);
  // What the sheet keeps showing while it slides away.
  const shown = useRef(local);
  if (local.visible) shown.current = local;

  useEffect(() => joinCapsuleConfirm.subscribe(() => setLocal(joinCapsuleConfirm.get())), []);

  const [group, setGroup] = useState(joinGroupConfirm.get());
  useEffect(() => joinGroupConfirm.subscribe(() => setGroup(joinGroupConfirm.get())), []);
  // The group whose contents the sheet holds, kept while it slides away.
  const shownGroup = useRef<typeof group | null>(null);
  if (group.visible) shownGroup.current = group;
  else if (local.visible) shownGroup.current = null;

  function unlock() {
    joinLock.current = false;
    setJoining(false);
  }

  function dismiss() {
    unlock();
    joinCapsuleConfirm.hide();
  }

  function goToCapsule(id: string) {
    joinCapsuleConfirm.hide();
    unlock();
    navigateToCapsule(id);
  }

  function retry() {
    // Null once closed: a tap during the slide-away must not bring the sheet back.
    const { id } = joinCapsuleConfirm.get();
    if (id) joinCapsuleConfirm.request(id);
  }

  async function accept() {
    const preview = local.preview;
    if (!preview || joinLock.current) return;
    // The confirm sheet can outlive the session it was opened under (e.g. the
    // user signs out while it's showing) — re-check rather than trusting a
    // captured session.
    const session = sessionStore.get();
    if (!session) {
      dismiss();
      return;
    }

    joinLock.current = true;
    setJoining(true);
    setState({ joinError: null });
    const result = await joinCapsule(preview, session.user.id);
    if (result === 'joined') {
      haptics.success();
      goToCapsule(preview.id);
      return;
    }
    const full = result === 'full';
    const message = full ? FULL_MESSAGE : "Couldn't join. Try again.";
    setState({ joinError: { message, full } });
    AccessibilityInfo.announceForAccessibility(message);
    unlock();
  }

  // A Modal would show above the opening animation; a cold-start link waits.
  const held = useOpeningHeld();
  const { visible } = local;
  // An invite can arrive while a photo or another sheet is open.
  const open = !held && (visible || group.visible);
  const { key, handlers } = useSheetRetry(open, () => toast.error('Close this to see your invite.'));
  const { loading, preview, failure, joinError } = shown.current;

  return (
    <Sheet key={key} {...handlers} visible={open} onClose={group.visible ? joinGroupConfirm.hide : dismiss}>
      <View>
        {shownGroup.current ? (
          <JoinGroupBody state={shownGroup.current} />
        ) : loading ? (
          <View accessible accessibilityLabel="Looking up capsule…">
            <SkeletonBox height={CARD.minHeight} borderRadius={22} />
          </View>
        ) : preview ? (
          <>
            <JoinCard preview={preview} />
            {joinError ? <JoinError message={joinError.message} /> : null}
            <JoinButtons
              member={preview.alreadyMember}
              joining={joining}
              full={!!joinError?.full}
              onAccept={accept}
              onOpen={() => goToCapsule(preview.id)}
              onDismiss={dismiss}
            />
          </>
        ) : failure ? (
          <LookupFailure
            failure={failure}
            onClose={dismiss}
            onRetry={failure === LOOKUP_ERRORS.connection ? retry : undefined}
          />
        ) : null}
      </View>
    </Sheet>
  );
}
