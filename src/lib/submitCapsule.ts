// Creates the capsule a validated draft describes (validateDraft runs first),
// then everything that hangs off it. Once the RPC has succeeded this never
// throws or reports failure: a retry would make a second capsule.
import { supabase } from './supabase';
import { sessionStore } from './sessionStore';
import { cache } from './cache';
import { toast } from './toast';
import { reportError } from './sentry';
import { uploadQueue } from './uploadQueue';
import { uploadCover } from './capsuleCover';
import { getGroup, getGroupMembers, updateGroup } from './groups';
import { pickDefaults } from './awardPool';
import { limitsForTier } from './tierLimits';
import type { FriendProfile } from './friends';
import type { PendingMedia } from '../types/navigation';
import type { CreateDraft } from '../components/create/types';
import { trimVideo } from '../../modules/expo-video-stitcher';

export type SubmitResult =
  | { ok: true; capsuleId: string; invited: FriendProfile[]; coverKey: string | null }
  | { ok: false; reason: 'limit' } | { ok: false; reason: 'error'; message: string };

const CREATE_FAILED = 'Failed to create capsule. Please try again.';

/** Together mode has no date of its own; the column still needs one. */
function placeholderUnlockDate() {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d;
}

export async function submitCapsule(
  d: CreateDraft,
  o: { isPro: boolean; entitlementsLoading: boolean; pendingMedia: PendingMedia[] | null },
): Promise<SubmitResult> {
  const user = sessionStore.get()?.user;
  if (!user) return { ok: false, reason: 'error', message: 'Not logged in — try signing out and back in.' };

  let capsuleId: string;
  try {
    // Free-tier cap: block a 4th active (non-unlocked) capsule client-side
    // before ever calling the RPC, so a capped host sees the paywall instead
    // of a wasted round-trip. The RPC enforces the same cap server-side (see
    // tierLimits.ts) — this is a UX shortcut, not the source of truth.
    // Only run once entitlements have resolved — while still loading, `isPro`
    // defaults to false, and pre-checking here would falsely paywall a real
    // Pro user who submits before the async entitlements fetch finishes.
    // Skipping it just defers enforcement to the RPC below, which knows the
    // true tier server-side.
    if (!o.entitlementsLoading && !o.isPro) {
      const { count } = await supabase
        .from('capsules')
        .select('id', { count: 'exact', head: true })
        .eq('owner_id', user.id)
        .neq('status', 'unlocked');
      // Fail-open is intentional: an undefined/failed count falls through to
      // the RPC, which re-enforces the cap server-side — do not flip this to
      // fail-closed.
      if ((count ?? 0) >= limitsForTier('free').activeCapsules) return { ok: false, reason: 'limit' };
    }

    // Capsule + owner capsule_members row are inserted atomically inside the
    // RPC — if either insert fails, Postgres rolls back the whole function
    // call, so this can never leave behind a members-less orphan capsule
    // (the old two-request flow could, and did: 10 orphans found in
    // production, invisible forever since the capsules SELECT policy has no
    // owner fallback).
    const { data, error } = await supabase.rpc('create_capsule_with_owner', {
      p_title: d.title.trim(),
      p_description: d.note.trim() || null,
      // The date is hidden in Together mode, so it gets a one-month placeholder.
      p_unlock_at: (d.unlockMode === 'proximity' ? placeholderUnlockDate() : d.unlockAt).toISOString(),
      p_contribution_lock_at: d.closeAt?.toISOString() ?? null,
      p_unlock_mode: d.unlockMode,
      p_superlative_voting_hours: d.votingHours,
      p_owner_preview_locked: d.surprise,
      p_occasion: d.occasion,
      p_visibility: 'invite',
      p_group_id: d.group?.id ?? null,
      p_contribution_start_at: d.startAt?.toISOString() ?? null,
      p_live_activity_enabled: d.liveActivity,
    });
    if (error?.message?.includes('CAPSULE_LIMIT_REACHED')) return { ok: false, reason: 'limit' };
    if (error || !data) return { ok: false, reason: 'error', message: CREATE_FAILED };
    capsuleId = data;
  } catch (err) {
    reportError(err, { where: 'submitCapsule.create' });
    return { ok: false, reason: 'error', message: CREATE_FAILED };
  }

  await seedAwards(capsuleId, d);
  if (d.group) await addGroup(capsuleId, d.group.id, user.id);
  if (o.pendingMedia?.length) await enqueueMedia(capsuleId, o.pendingMedia, o.isPro || o.entitlementsLoading);
  cache.invalidate('capsules', 'profile');

  // Together: a slow cover upload must not hold up the invites.
  const [coverKey, invited] = await Promise.all([
    d.coverUri ? saveCover(capsuleId, d.coverUri) : null,
    // A group capsule takes its people from the group.
    d.group ? [] : invite(capsuleId, d.invitees),
  ]);

  return { ok: true, capsuleId, invited, coverKey };
}

async function saveCover(capsuleId: string, coverUri: string): Promise<string | null> {
  try {
    return (await uploadCover(capsuleId, coverUri, null)).key;
  } catch {
    // uploadCover has already reported it.
    toast.error("Couldn't save the cover — you can add it from the capsule.");
    return null;
  }
}

// Seed the 4 themed default awards from the chosen occasion. The owner
// reviews/regenerates them on the capsule's own DefaultAwardsCard(mode="manage")
// pre-unlock.
async function seedAwards(capsuleId: string, d: CreateDraft) {
  try {
    const defaultAwards = pickDefaults(d.occasion);
    if (defaultAwards.length === 0) return;
    const { error } = await supabase.rpc('set_default_superlatives', {
      p_capsule_id: capsuleId,
      p_awards: defaultAwards,
    });
    if (error) throw error;
  } catch {
    // Non-fatal — the capsule is already created and usable; the owner
    // can still seed/regenerate defaults from the capsule page pre-unlock.
    // Still worth a toast: a silently-empty awards section otherwise
    // looks like a bug rather than a one-off write failure to retry.
    toast.error("Couldn't set up default awards — you can add them from the capsule.");
  }
}

// group_id was already set in the create_capsule_with_owner call.
async function addGroup(capsuleId: string, groupId: string, userId: string) {
  try {
    const groupMembers = await getGroupMembers(groupId);
    // A failed fetch answers [], and a real group always has at least its creator.
    if (groupMembers.length === 0) throw new Error('No group members loaded');
    const otherMembers = groupMembers.filter(m => m.user_id !== userId);
    if (otherMembers.length > 0) {
      // Membership in a group is standing consent to its capsules (GROUPS.md
      // #6) — joined_at is set immediately, same as the cron path, instead
      // of leaving these as pending invites nobody actually needs to accept.
      // This also routes notify_on_invite to its `group_capsule` branch
      // rather than a fake pending "invite" card.
      const { error } = await supabase.from('capsule_members').insert(
        otherMembers.map(m => ({
          capsule_id: capsuleId,
          user_id: m.user_id,
          role: 'contributor',
          joined_at: new Date().toISOString(),
        }))
      );
      if (error) throw error;
      let notifyFailures = 0;
      for (const m of otherMembers) {
        try {
          const { error: pushError } = await supabase.functions.invoke('send-invite-push', {
            body: { capsuleId, inviteeId: m.user_id },
          });
          if (pushError) throw pushError;
        } catch {
          notifyFailures += 1; // best-effort — membership itself is unaffected
        }
      }
      if (notifyFailures > 0) {
        toast.error(
          notifyFailures === otherMembers.length
            ? "Couldn't notify group members — they'll still see it in the app."
            : `Couldn't notify ${notifyFailures} group member${notifyFailures === 1 ? '' : 's'} — they'll still see it in the app.`
        );
      }
    }
  } catch (err) {
    reportError(err, { where: 'submitCapsule.groupMembers' });
    toast.error("Couldn't add the group's members — you can invite them from the capsule.");
  }

  try {
    // GROUPS.md #12 — a manually-started capsule for a scheduled group
    // shouldn't leave the cron free to also fire one an interval later on
    // the group's old schedule. Push next_capsule_at out from now. Silent
    // best-effort: worst case is one extra capsule next cycle, not worth
    // alarming the user over on their own "Lock Capsule" tap.
    const group = await getGroup(groupId);
    if (group && group.recurrence_interval !== 'manual') {
      await updateGroup(groupId, { recurrence: group.recurrence_interval });
    }
  } catch (err) {
    reportError(err, { where: 'submitCapsule.groupSchedule' });
  }

  cache.invalidate('groups', `group:${groupId}`, `group-capsules:${groupId}`);
}

// Route through the same background upload queue CapsuleDetail renders as
// pending tiles + a truthful "N added · M failed" drain toast — uploading
// inline with an empty catch per item made failed items silently vanish,
// discovered at unlock months later. The queue makes failures visible and
// retryable.
async function enqueueMedia(capsuleId: string, pendingMedia: PendingMedia[], proCap: boolean) {
  try {
    // Video-length gate: the new capsule's owner is the current user, so the
    // cap is their own tier's. Over-cap videos are TRIMMED (first N seconds)
    // rather than dropped or uploaded full — the interactive Trim/Upgrade/Skip
    // sheet lives on PreviewScreen; here the capsule is already committed, so a
    // silent trim + honest toast is the right call. Fail-open when durationMs is
    // unknown.
    //
    // Also fail open while entitlements are unresolved: `isPro` is false both
    // for a confirmed free account and for one we simply couldn't determine,
    // and trimming on that guess silently destroys a paying user's footage.
    // Video length has no server backstop, so the worst case here is one long
    // clip from a free user — versus irreversible loss for a Pro one.
    const cap = limitsForTier(proCap ? 'pro' : 'free').videoSeconds;
    const isOver = (m: PendingMedia) =>
      m.mediaType === 'video' && m.durationMs != null && m.durationMs / 1000 > cap;
    const overCount = pendingMedia.filter(isOver).length;
    let toEnqueue = pendingMedia;
    if (overCount > 0) {
      try {
        toEnqueue = await Promise.all(
          pendingMedia.map(async (m) =>
            isOver(m)
              ? { ...m, uri: await trimVideo(m.uri, cap), durationMs: cap * 1000, mimeType: 'video/mp4' }
              : m
          )
        );
        toast.show(`Trimmed ${overCount > 1 ? `${overCount} videos` : 'your video'} to the ${cap}s limit.`);
      } catch {
        // Trim unavailable (e.g. no native build yet): drop the over-cap clips
        // rather than upload full-length past the cap.
        toEnqueue = pendingMedia.filter((m) => !isOver(m));
        toast.error('Some videos were too long and were skipped.');
      }
    }
    uploadQueue.enqueue(
      toEnqueue.map(m => ({
        capsuleId,
        uri: m.uri,
        mediaType: m.mediaType,
        altUri: m.altUri,
        caption: m.caption,
        mimeType: m.mimeType,
      }))
    );
  } catch (err) {
    reportError(err, { where: 'submitCapsule.media' });
    toast.error("Couldn't add your media — you can add it from the capsule.");
  }
}

/** One row each, so one refusal doesn't drop the rest. Returns who got in. */
async function invite(capsuleId: string, invitees: FriendProfile[]): Promise<FriendProfile[]> {
  const invited: FriendProfile[] = [];
  for (const person of invitees) {
    try {
      const { error } = await supabase.from('capsule_members').insert({
        capsule_id: capsuleId,
        user_id: person.id,
        role: 'contributor',
      });
      if (error) throw error;
      invited.push(person);
      // Best effort: the in-app notification comes from a DB trigger anyway.
      supabase.functions.invoke('send-invite-push', { body: { capsuleId, inviteeId: person.id } }).catch(() => {});
    } catch (err) {
      reportError(err, { where: 'submitCapsule.invite' });
    }
  }
  const failed = invitees.length - invited.length;
  if (failed > 0) {
    toast.error(`Couldn't invite ${failed} ${failed === 1 ? 'person' : 'people'} — you can add them from the capsule.`);
  }
  return invited;
}
