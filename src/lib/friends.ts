import { supabase } from './supabase';
import { sessionStore } from './sessionStore';

// Friendship helpers. A friendship is one row in `friendships` with a directional
// requester/addressee and a status of 'pending' or 'accepted'. The pair is unique
// regardless of direction, so there's at most one row per (me, other).

export type FriendStatus = 'none' | 'friends' | 'incoming' | 'outgoing';

export type FriendProfile = {
  id: string;
  display_name: string;
  avatar_url: string | null;
};

function myId(): string | null {
  return sessionStore.get()?.user?.id ?? null;
}

/** Matches either direction of the pair (me↔other). */
function pairFilter(me: string, other: string): string {
  return `and(requester_id.eq.${me},addressee_id.eq.${other}),and(requester_id.eq.${other},addressee_id.eq.${me})`;
}

/** Where do I stand with this user? Throws if the query fails, which must not read as "none". */
export async function getFriendStatus(otherId: string): Promise<FriendStatus> {
  const me = myId();
  if (!me || me === otherId) return 'none';
  const { data, error } = await supabase
    .from('friendships')
    .select('requester_id, addressee_id, status')
    .or(pairFilter(me, otherId))
    .maybeSingle();
  if (error) throw error;
  if (!data) return 'none';
  if (data.status === 'accepted') return 'friends';
  // pending — incoming if they requested me, outgoing if I requested them.
  return data.requester_id === me ? 'outgoing' : 'incoming';
}

/** `status` is set only when the write changed nothing: it is where the pair really stands. */
export type FriendResult = { error?: string; status?: FriendStatus };

async function unchanged(otherId: string, error: string): Promise<FriendResult> {
  try {
    return { status: await getFriendStatus(otherId) };
  } catch {
    return { error };
  }
}

export async function sendFriendRequest(otherId: string): Promise<FriendResult> {
  const me = myId();
  if (!me) return { error: 'Not signed in' };
  if (me === otherId) return { error: "You can't friend yourself" };
  const failed = 'Could not send request. Try again.';
  const { error } = await supabase
    .from('friendships')
    .insert({ requester_id: me, addressee_id: otherId, status: 'pending' });
  if (!error) return {};
  // 23505 = the pair already has a row, possibly their request to me.
  if (error.code !== '23505') return { error: failed };
  const now = await unchanged(otherId, failed);
  return now.status === 'none' ? { error: failed } : now;
}

/** Accept an incoming request (I'm the addressee). */
export async function acceptFriendRequest(otherId: string): Promise<FriendResult> {
  const me = myId();
  if (!me) return { error: 'Not signed in' };
  const failed = 'Could not accept request. Try again.';
  const { data, error } = await supabase
    .from('friendships')
    .update({ status: 'accepted' })
    .eq('requester_id', otherId)
    .eq('addressee_id', me)
    .eq('status', 'pending')
    .select('id');
  if (error) return { error: failed };
  return data?.length ? {} : unchanged(otherId, failed);
}

// Pending only: a stale screen must never delete an accepted friendship.
async function deleteRequest(requester: string, addressee: string, otherId: string): Promise<FriendResult> {
  const failed = 'Could not update. Try again.';
  const { data, error } = await supabase
    .from('friendships')
    .delete()
    .eq('requester_id', requester)
    .eq('addressee_id', addressee)
    .eq('status', 'pending')
    .select('id');
  if (error) return { error: failed };
  return data?.length ? {} : unchanged(otherId, failed);
}

export async function declineFriendRequest(otherId: string): Promise<FriendResult> {
  const me = myId();
  return me ? deleteRequest(otherId, me, otherId) : { error: 'Not signed in' };
}

export async function cancelFriendRequest(otherId: string): Promise<FriendResult> {
  const me = myId();
  return me ? deleteRequest(me, otherId, otherId) : { error: 'Not signed in' };
}

/** Unfriend: deletes the pair row whatever its status. */
export async function removeFriendship(otherId: string): Promise<{ error?: string }> {
  const me = myId();
  if (!me) return { error: 'Not signed in' };
  const { error } = await supabase
    .from('friendships')
    .delete()
    .or(pairFilter(me, otherId));
  if (error) return { error: 'Could not update. Try again.' };
  return {};
}

/** Accepted friends, as the other-party profiles. Throws if the query fails. */
export async function listFriends(): Promise<FriendProfile[]> {
  const me = myId();
  if (!me) return [];
  const { data, error } = await supabase
    .from('friendships')
    .select(
      'requester_id, addressee_id, requester:users!friendships_requester_id_fkey(id, display_name, avatar_url), addressee:users!friendships_addressee_id_fkey(id, display_name, avatar_url)'
    )
    .eq('status', 'accepted')
    .or(`requester_id.eq.${me},addressee_id.eq.${me}`);
  if (error) throw error;
  return (data ?? [])
    .map((r: any) => (r.requester_id === me ? r.addressee : r.requester))
    .filter(Boolean) as FriendProfile[];
}

/** Incoming pending requests (people who asked to friend me), with their profiles. Throws if the query fails. */
export async function listIncomingRequests(): Promise<FriendProfile[]> {
  const me = myId();
  if (!me) return [];
  const { data, error } = await supabase
    .from('friendships')
    .select('requester:users!friendships_requester_id_fkey(id, display_name, avatar_url)')
    .eq('status', 'pending')
    .eq('addressee_id', me);
  if (error) throw error;
  return (data ?? []).map((r: any) => r.requester).filter(Boolean) as FriendProfile[];
}

/** Outgoing pending requests (people I asked), with their profiles. */
export async function listOutgoingRequests(): Promise<FriendProfile[]> {
  const me = myId();
  if (!me) return [];
  const { data } = await supabase
    .from('friendships')
    .select('addressee:users!friendships_addressee_id_fkey(id, display_name, avatar_url)')
    .eq('status', 'pending')
    .eq('requester_id', me);
  return (data ?? []).map((r: any) => r.addressee).filter(Boolean) as FriendProfile[];
}

export type SharedCapsules = Record<string, { count: number; thumbnailKey: string | null }>;

/**
 * Opened capsules I share with each friend, keyed by friend id, with the newest
 * thumbnail's storage key. Friends who share none are absent. Throws on failure.
 */
export async function sharedCapsules(): Promise<SharedCapsules> {
  if (!myId()) return {};
  const { data, error } = await supabase.rpc('friend_shared_capsules');
  if (error) throw error;
  const shared: SharedCapsules = {};
  for (const row of data ?? []) {
    shared[row.friend_id] = { count: row.shared_count, thumbnailKey: row.thumbnail_key };
  }
  return shared;
}
