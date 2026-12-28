// Creates the capsule a validated draft describes (validateDraft runs first),
// then everything that hangs off it. Once the RPC has succeeded this never
// throws or reports failure: a retry would make a second capsule.
import { supabase } from './supabase';
import { sessionStore } from './sessionStore';
import { cache } from './cache';
import { toast } from './toast';
import { reportError } from './sentry';
import { uploadQueue } from './uploadQueue';
import { deleteSharedCopies } from './sharedFiles';
import { uploadCover } from './capsuleCover';
import { getGroupMembers } from './groups';
import { pickDefaults } from './awardPool';
import { limitsForTier } from './tierLimits';
import type { FriendProfile } from './friends';
import type { PendingMedia } from '../types/navigation';
import type { CreateDraft } from '../components/create/types';
import { trimVideo } from '../../modules/expo-video-stitcher';

export type SubmitResult =
  | { ok: true; capsuleId: string; invited: FriendProfile[]; coverKey: string | null }
  | { ok: false; reason: 'limit' } | { ok: false; reason: 'error'; message: string };

const CREATE_FAILED = "Couldn't create the capsule. Try again.";

/** A create that may or may not have reached the server. */
export type LostAttempt = { userId: string; since: number; params: ReturnType<typeof createParams> };
export type LostAttemptRef = { current: LostAttempt | null };

/** The phone's clock may run ahead of the server's. */
const CLOCK_SKEW_MS = 10 * 60_000;

/** Together mode has no date of its own; the column still needs one. */
function placeholderUnlockDate() {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d;
}

function createParams(d: CreateDraft, placeholder: string | undefined) {
  return {
    p_title: d.title.trim(),
    p_description: d.note.trim() || null,
    // The date is hidden in Together mode, so it gets a one-month placeholder.
    p_unlock_at: d.unlockMode === 'proximity'
      ? placeholder ?? placeholderUnlockDate().toISOString()
      : d.unlockAt.toISOString(),
    p_contribution_lock_at: d.closeAt?.toISOString() ?? null,
    p_unlock_mode: d.unlockMode,
    p_superlative_voting_hours: d.votingHours,
    p_owner_preview_locked: d.surprise,
    p_occasion: d.occasion,
    p_visibility: 'invite',
    p_group_id: d.group?.id ?? null,
    p_contribution_start_at: d.startAt?.toISOString() ?? null,
    p_live_activity_enabled: d.liveActivity,
  };
}

/** The capsule a lost attempt made, if it made one. Throws when it can't tell. */
async function findLost({ userId, since, params }: LostAttempt): Promise<string | null> {
  const { data, error } = await supabase
    .from('capsules')
    .select('id')
    .eq('owner_id', userId)
    .eq('title', params.p_title)
    .eq('unlock_at', params.p_unlock_at)
    .gte('created_at', new Date(since - CLOCK_SKEW_MS).toISOString())
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  return data?.[0]?.id ?? null;
}

export async function submitCapsule(
  d: CreateDraft,
  o: {
    isPro: boolean; entitlementsLoading: boolean; pendingMedia: PendingMedia[] | null;
    /** Held by the screen across retries. */
    lost?: LostAttemptRef;
  },
): Promise<SubmitResult> {
  const user = sessionStore.get()?.user;
  if (!user) return { ok: false, reason: 'error', message: 'Not logged in. Try signing out and back in.' };

  const previous = o.lost?.current?.userId === user.id ? o.lost.current : null;
  const params = createParams(d, previous?.params.p_unlock_mode === 'proximity' ? previous.params.p_unlock_at : undefined);
  // The same draft again, after a reply that never came.
  const retry = previous && JSON.stringify(previous.params) === JSON.stringify(params) ? previous : null;
  const attempt: LostAttempt = { userId: user.id, since: retry?.since ?? Date.now(), params };
  let sent = false;

  let capsuleId: string | null = null;
  try {
    // Before the cap check: the lost capsule may be the third.
    if (retry) capsuleId = await findLost(retry);

    // Free-tier cap: block a 4th active (non-unlocked) capsule client-side
    // before ever calling the RPC, so a capped host sees the paywall instead
    // of a wasted round-trip. The RPC enforces the same cap server-side (see
    // tierLimits.ts) — this is a UX shortcut, not the source of truth.
    // Only run once entitlements have resolved — while still loading, `isPro`
    // defaults to false, and pre-checking here would falsely paywall a real
    // Pro user who submits before the async entitlements fetch finishes.
    // Skipping it just defers enforcement to the RPC below, which knows the
    // true tier server-side.
    if (!capsuleId && !o.entitlementsLoading && !o.isPro) {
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

    if (!capsuleId) {
      // Capsule + owner capsule_members row are inserted atomically inside the
      // RPC — if either insert fails, Postgres rolls back the whole function
      // call, so this can never leave behind a members-less orphan capsule
      // (the old two-request flow could, and did: 10 orphans found in
      // production, invisible forever since the capsules SELECT policy has no
      // owner fallback).
      sent = true;
      const { data, error } = await supabase.rpc('create_capsule_with_owner', params);
      if (error?.message?.includes('CAPSULE_LIMIT_REACHED')) return { ok: false, reason: 'limit' };
      if (error || !data) {
        // A code means the server answered and rolled back; a dropped
        // connection or a gateway page has none.
        if (!error?.code && o.lost) o.lost.current = attempt;
        return { ok: false, reason: 'error', message: CREATE_FAILED };
      }
      capsuleId = data as string;
    }
    if (o.lost) o.lost.current = null;
  } catch (err) {
    if (sent && o.lost) o.lost.current = attempt;
    reportError(err, { where: 'submitCapsule.create' });
    return { ok: false, reason: 'error', message: CREATE_FAILED };
  }

  // First: from here the media exists only in memory until the queue has saved it.
  if (o.pendingMedia?.length) await enqueueMedia(capsuleId, o.pendingMedia, o.isPro || o.entitlementsLoading, d.startAt);
  await seedAwards(capsuleId, d);
  if (d.group) await addGroup(capsuleId, d.group.id, user.id);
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
    toast.error("Couldn't save the cover. You can add it from the capsule.");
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
    toast.error("Couldn't set up default awards. You can add them from the capsule.");
  }
}

// group_id was already set in the create_capsule_with_owner call.
async function addGroup(capsuleId: string, groupId: string, userId: string) {
  try {
    const groupMembers = await getGroupMembers(groupId);
    // A real group always has at least its creator.
    if (groupMembers.length === 0) throw new Error('No group members loaded');
    const otherMembers = groupMembers.filter(m => m.user_id !== userId);
    if (otherMembers.length > 0) {
      // Membership in a group is standing consent to its capsules (GROUPS.md
      // #6) — joined_at is set immediately, same as the cron path, instead
      // of leaving these as pending invites nobody actually needs to accept.
      // This also routes notify_on_invite to its `group_capsule` branch
      // rather than a fake pending "invite" card.
      const added = await insertGroup(capsuleId, otherMembers.map(m => ({
        capsule_id: capsuleId,
        user_id: m.user_id,
        role: 'contributor',
        joined_at: new Date().toISOString(),
      })));
      // Not awaited: a big group takes minutes, one push at a time.
      void notifyGroup(capsuleId, added, userId);
    }
  } catch (err) {
    reportError(err, { where: 'submitCapsule.groupMembers' });
    toast.error("Couldn't add the people in the group. You can invite them from the capsule.");
  }

  cache.invalidate('groups', `group:${groupId}`, `group-capsules:${groupId}`);
}

const FREE_CAP = limitsForTier('free').membersPerCapsule;
const PRO_CAP = limitsForTier('pro').membersPerCapsule;

/** Adds as many as the capsule holds, says how many didn't fit, and returns who got in. */
async function insertGroup(capsuleId: string, rows: { capsule_id: string; user_id: string; role: string; joined_at: string }[]): Promise<string[]> {
  // The server skips whoever doesn't fit. One that refuses the whole batch
  // instead gets it again at the size of each tier's cap, the owner's spot aside.
  let tried = rows;
  for (const size of [rows.length, PRO_CAP - 1, FREE_CAP - 1]) {
    if (size > tried.length) continue;
    tried = rows.slice(0, size);
    const { error } = await supabase.from('capsule_members').insert(tried);
    if (!error) break;
    if (!error.message?.includes('MEMBER_LIMIT_REACHED') || size <= FREE_CAP - 1) throw error;
  }

  const { data, error } = await supabase.from('capsule_members').select('user_id').eq('capsule_id', capsuleId);
  // They are in; only the count is unknown.
  if (error || !data) return tried.map(r => r.user_id);
  const present = new Set(data.map(r => r.user_id));
  const added = tried.filter(r => present.has(r.user_id)).map(r => r.user_id);
  const left = rows.length - added.length;
  // Someone can also be left out for a reason that isn't ours to tell (a block),
  // so this speaks only when the capsule is full.
  if (left > 0 && (data.length === FREE_CAP || data.length === PRO_CAP)) {
    toast.error(`This capsule is full. ${left} ${left === 1 ? 'person' : 'people'} from the group didn't fit.`);
  }
  return added;
}

/** Outlives submitCapsule, so it stops if that account has left, and never throws. */
async function notifyGroup(capsuleId: string, inviteeIds: string[], userId: string) {
  let failures = 0;
  for (const inviteeId of inviteeIds) {
    if (sessionStore.get()?.user.id !== userId) return;
    try {
      const { error } = await supabase.functions.invoke('send-invite-push', { body: { capsuleId, inviteeId } });
      if (error) throw error;
    } catch {
      failures += 1; // best-effort — membership itself is unaffected
    }
  }
  if (failures > 0 && sessionStore.get()?.user.id === userId) {
    toast.error(
      failures === inviteeIds.length
        ? "Couldn't notify the group. They'll still see it in the app."
        : `Couldn't notify ${failures} ${failures === 1 ? 'person' : 'people'} in the group. They'll still see it in the app.`
    );
  }
}

// Route through the same background upload queue CapsuleDetail renders as
// pending tiles + a truthful "N added · M failed" drain toast — uploading
// inline with an empty catch per item made failed items silently vanish,
// discovered at unlock months later. The queue makes failures visible and
// retryable.
async function enqueueMedia(capsuleId: string, pendingMedia: PendingMedia[], proCap: boolean, startAt: Date | null) {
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
    // The server takes nothing before the start date, so the items wait for it.
    const notBefore = startAt && startAt.getTime() > Date.now() ? startAt.getTime() : undefined;
    // orMemory: the capsule exists and Preview is gone, so there is no screen to
    // go back to with the media.
    const kept = await uploadQueue.enqueue(
      toEnqueue.map(m => ({
        capsuleId,
        uri: m.uri,
        mediaType: m.mediaType,
        altUri: m.altUri,
        caption: m.caption,
        takenAt: m.takenAt,
        mimeType: m.mimeType,
        notBefore,
      })),
      { orMemory: true },
    );
    if (notBefore && toEnqueue.length > 0) toast.show('Your memories go in when uploads open.');
    if (kept === 'saved') deleteSharedCopies(pendingMedia.flatMap(m => [m.uri, m.altUri]));
  } catch (err) {
    reportError(err, { where: 'submitCapsule.media' });
    toast.error("Couldn't add your memories. You can add them from the capsule.");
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
    toast.error(`Couldn't invite ${failed} ${failed === 1 ? 'person' : 'people'}. You can add them from the capsule.`);
  }
  return invited;
}
