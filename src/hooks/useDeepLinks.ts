import { useEffect } from 'react';
import { Linking } from 'react-native';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { navigationRef } from '../lib/navigationRef';
import { toast } from '../lib/toast';
import { pendingJoinStash } from '../lib/pendingJoinStash';
import { pendingOpenStash } from '../lib/pendingOpenStash';
import { parseDeepLink } from '../lib/deepLinkRoute';
import { joinCapsuleConfirm } from '../components/JoinCapsuleConfirm';
import { joinGroupConfirm } from '../components/JoinGroupConfirm';

function navigateWhenReady(fn: () => void) {
  if (navigationRef.isReady()) {
    fn();
  } else {
    setTimeout(() => navigateWhenReady(fn), 100);
  }
}

// Like navigateWhenReady, but for routes that only exist in a navigator that
// isn't mounted yet at the moment we want to navigate — e.g. the reset-password
// deep link fires while the user is still signed out (AuthNavigator mounted,
// ResetPassword lives in AppNavigator). navigationRef.isReady() only tells us
// SOME navigator is mounted, not the right one, so a single navigate() call
// can silently no-op if it races the sign-in state change that swaps
// AuthNavigator for AppNavigator. This retries until navigationRef actually
// reports the target route as current, or gives up after `attempts`.
function navigateUntilRouteActive(
  routeName: string,
  navigate: () => void,
  attempts: number = 40,
  intervalMs: number = 250
) {
  if (navigationRef.isReady()) {
    if (navigationRef.getCurrentRoute()?.name === routeName) {
      return; // already there — stop immediately, don't navigate again
    }
    navigate();
    if (navigationRef.getCurrentRoute()?.name === routeName) {
      return; // landed synchronously
    }
  }
  if (attempts <= 1) {
    console.warn(`[useDeepLinks] gave up navigating to ${routeName} after retries`);
    return;
  }
  setTimeout(() => navigateUntilRouteActive(routeName, navigate, attempts - 1, intervalMs), intervalMs);
}

// Open an existing capsule from a Live Activity or widget tap. Unlike a join link,
// there's no membership write — the user is already a member (both only show
// a member's own capsules).
function openCapsule(capsuleId: string, camera: boolean) {
  navigateWhenReady(() => {
    if (camera) {
      // CameraScreen reads targetCapsuleId and threads it into its Preview
      // navigation, so the capsule arrives preselected.
      (navigationRef as any).navigate('Tabs', {
        screen: 'Camera',
        params: { targetCapsuleId: capsuleId },
      });
    } else {
      (navigationRef as any).navigate('CapsuleDetail', { capsuleId });
    }
  });
}

async function handleUrl(url: string | null) {
  if (!url) return;

  const route = parseDeepLink(url);
  if (!route) return;

  switch (route.kind) {
    case 'reset': {
      // Password reset: capsule://reset-password?code=...
      if (!route.code) {
        // No PKCE code on the link. This is where an attacker-supplied
        // implicit-flow #access_token=...&refresh_token=... fragment now
        // lands — parseDeepLink discards the fragment entirely, so there is
        // no code to redeem and nothing session-establishing happens here.
        toast.error('This password reset link is invalid or expired — request a new one.');
        return;
      }
      // exchangeCodeForSession only succeeds when THIS device holds the
      // code_verifier that was stored locally when the reset was requested
      // (resetPasswordForEmail persists it under PKCE). A code supplied by
      // an attacker over the unauthenticated capsule:// scheme has no
      // matching verifier on the victim's device and is rejected.
      const { error } = await supabase.auth.exchangeCodeForSession(route.code);
      if (error) {
        toast.error('This password reset link is invalid or expired — request a new one.');
        return;
      }
      // Signed-out is the canonical case here — exchangeCodeForSession just
      // triggered a sign-in that swaps AuthNavigator for AppNavigator a tick
      // later, and ResetPassword only exists in the latter. Retry until it's
      // actually the active route (~10s budget) instead of
      // navigateWhenReady's single shot, which drops silently if it fires
      // before the swap.
      navigateUntilRouteActive('ResetPassword', () => {
        (navigationRef as any).navigate('ResetPassword');
      });
      return;
    }

    case 'open': {
      // Live Activity and widget taps: capsule://capsule/<id> and capsule://capsule/<id>/camera
      if (!sessionStore.get()) {
        // Don't drop the tap — drain it after sign-in.
        pendingOpenStash.set({ capsuleId: route.capsuleId, camera: route.camera });
        return;
      }
      openCapsule(route.capsuleId, route.camera);
      return;
    }

    case 'create': {
      // Widget "Start a capsule". On a cold start the session may still be
      // restoring, so wait for it; signed out, nothing happens.
      const session = sessionStore.get() ?? (await supabase.auth.getSession()).data.session;
      if (!session) return;
      // AppNavigator, which has the route, may not be mounted yet.
      navigateUntilRouteActive('CreateCapsule', () => {
        (navigationRef as any).navigate('CreateCapsule');
      });
      return;
    }

    case 'join': {
      // capsule://join/<id> is an unauthenticated custom scheme — any web
      // page or app can fire it (Linking.addEventListener/getInitialURL
      // above have no way to distinguish a user-intended tap from an
      // attacker-crafted one). Opening the link is therefore navigation to
      // a PREVIEW, not consent: no capsule_members write happens here.
      // joinCapsuleConfirm fetches capsule_join_preview(...) and shows a
      // confirm sheet; the actual INSERT/UPDATE only runs if the user taps
      // "Accept invite" (see src/components/JoinCapsuleConfirm.tsx). F6 (CSRF).
      const session = sessionStore.get();
      if (!session) {
        // Signed out: stash the id instead of dropping the link. useDeepLinks
        // drains this the moment a session shows up (sign-in / sign-up) —
        // draining still only opens the confirm sheet, never auto-joins.
        pendingJoinStash.set({ kind: 'capsule', id: route.capsuleId });
        return;
      }
      joinCapsuleConfirm.request(route.capsuleId);
      return;
    }

    case 'group': {
      // Same trust level as 'join': this only ever opens the confirm sheet.
      if (!sessionStore.get()) {
        pendingJoinStash.set({ kind: 'group', code: route.code });
        return;
      }
      joinGroupConfirm.request(route.code);
      return;
    }
  }
}

export function useDeepLinks(session?: Session | null) {
  useEffect(() => {
    Linking.getInitialURL().then(handleUrl);
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!session) return;

    const stashedJoin = pendingJoinStash.get();
    const stashedOpen = pendingOpenStash.get();

    // Both stashes are drained in the same pass. If both are set (the user
    // tapped a join link AND a Live Activity card while signed out), join
    // wins — it opens the confirm sheet (see the 'join' case in handleUrl),
    // which the user can still act on, so it must not be pre-empted by
    // openCapsule's plain navigation. The losing stash is deliberately
    // DISCARDED here, not left for a later drain: if it survived, a future
    // unrelated sign-in (sign out, then back in) would replay it as a stale,
    // out-of-context navigation. So pendingOpenStash is unconditionally
    // cleared below, whether or not it ends up acted on — don't remove this
    // clear() just because the join branch already returns; that's exactly
    // the bug this guards against.
    pendingOpenStash.clear();

    if (stashedJoin) {
      pendingJoinStash.clear();
      // Draining after sign-in still only opens the confirm sheet — the
      // user must explicitly accept, same as the live-tap path above.
      if (stashedJoin.kind === 'group') joinGroupConfirm.request(stashedJoin.code);
      else joinCapsuleConfirm.request(stashedJoin.id);
      return;
    }

    if (stashedOpen) {
      openCapsule(stashedOpen.capsuleId, stashedOpen.camera);
    }
  }, [session]);
}
