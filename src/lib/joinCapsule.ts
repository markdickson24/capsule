// Server side of joining from a QR code or a link, shared by QRScannerScreen and
// JoinCapsuleConfirm.
import { supabase } from './supabase';
import { cache } from './cache';
import { reportError } from './sentry';
import { JoinPreview, parseJoinPreview } from './joinPreview';

/**
 * Null when there is no such capsule; throws when it couldn't be loaded.
 * A user about to join is not yet a member, and the capsules SELECT policy is membership-gated — so read the preview via a
 * SECURITY DEFINER RPC that returns only minimal, non-sensitive fields.
 */
export async function fetchJoinPreview(capsuleId: string): Promise<JoinPreview | null> {
  const { data, error } = await supabase.rpc('capsule_join_preview', { p_capsule_id: capsuleId });
  // supabase-js resolves with `error` set. 22P02 is an id that isn't a uuid: a bad
  // invite, where retrying can't help. Anything else must not read as one.
  if (error && error.code !== '22P02') throw error;
  const row = (data as any)?.[0];
  return row ? parseJoinPreview(row) : null;
}

export type JoinResult = 'joined' | 'full' | 'failed';

export async function joinCapsule(preview: JoinPreview, userId: string): Promise<JoinResult> {
  try {
    if (preview.isPending) {
      // An invite already exists but was never accepted. capsule_members has
      // UNIQUE (capsule_id, user_id), so inserting would fail with 23505 —
      // accepting is an UPDATE of joined_at, which is exactly the one column
      // clients are granted on this table.
      const { error } = await supabase
        .from('capsule_members')
        .update({ joined_at: new Date().toISOString() })
        .eq('capsule_id', preview.id)
        .eq('user_id', userId);
      if (error) throw error;
      cache.invalidate('capsules', 'profile', 'notifications', 'home-invites');
    } else if (!preview.alreadyMember) {
      // Accepting is the consent act — join immediately (joined_at set), don't
      // leave a pending invite the user has to accept a second time from Alerts.
      // The notify_on_invite trigger already fires off this insert; no
      // client-side notifications insert is needed (and it has no INSERT
      // policy — it always errors).
      const { error } = await supabase.from('capsule_members').insert({
        capsule_id: preview.id,
        user_id: userId,
        role: 'contributor',
        joined_at: new Date().toISOString(),
      });
      if (error) throw error;
      cache.invalidate('capsules', 'profile', 'home-invites');
    }
    return 'joined';
  } catch (e: any) {
    const raw = `${e?.message ?? ''} ${e?.code ?? ''}`;

    // enforce_member_limit fires on every join path, this one included.
    // Without a specific message the user just sees "try again" and retries
    // forever against a cap that will never move on its own.
    if (raw.includes('MEMBER_LIMIT_REACHED')) return 'full';
    // 23505 = unique violation: already a member. The preview said otherwise,
    // so it went stale (joined on another device, or accepted an invite
    // between the preview and the tap). Treat it as success — they're in.
    if (raw.includes('23505') || raw.toLowerCase().includes('duplicate key')) {
      cache.invalidate('capsules', 'profile', 'home-invites');
      return 'joined';
    }
    return 'failed';
  }
}

export const FULL_MESSAGE = 'This capsule is full. Ask the owner to upgrade for more people.';

/** The cover for someone who may not be a member yet. Null keeps the gradient. */
export async function fetchJoinCover(capsuleId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.functions.invoke('join-cover', { body: { capsule_id: capsuleId } });
    if (error) throw error;
    return (data as { url?: string | null } | null)?.url ?? null;
  } catch (err) {
    reportError(err, { where: 'joinCapsule.cover' });
    return null;
  }
}
