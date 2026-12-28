import { supabase } from './supabase';
import { sessionStore } from './sessionStore';
import { fetchAwardsData } from './awardsData';
import { reportError } from './sentry';
import { chunk, readAllPages } from '../../supabase/functions/_shared/paging';

const CAPSULE_COLUMNS = 'id, owner_id, title, description, status, unlock_at, unlocked_at, unlock_mode, owner_preview_locked, contribution_lock_at, contribution_start_at, created_at, archived_at, occasion, cover_key, superlative_voting_closes_at, superlative_voting_finalized_at, live_activity_enabled, from_schedule, group_id, group:groups!capsules_group_id_fkey(created_by, name, owner_early_look, member_limit, photo_limit), owner:users!capsules_owner_id_fkey(subscription_tier)';

/** The capsule and its members. */
const core = (id: string) => Promise.all([
  supabase.from('capsules').select(CAPSULE_COLUMNS).eq('id', id).single(),
  supabase
    .from('capsule_members')
    .select('user_id, role, joined_at, archived_at, checkin_at, live_activity_override, users(display_name, avatar_url)')
    .eq('capsule_id', id),
]);

/**
 * Newest first, all of them: a response holds 1,000 rows and a dorm week has
 * more. Empty while RLS hides them (locked surprise mode, owner included).
 */
const media = async (id: string) => {
  const { rows, error } = await readAllPages((from, to) => supabase
    .from('media')
    .select('id, storage_key, alt_storage_key, thumbnail_key, uploader_id, uploaded_at, taken_at, media_type, caption')
    .eq('capsule_id', id)
    .order('uploaded_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to));
  // Never a partial list passed off as the whole one.
  if (error) return { data: null, error };
  // An upload between two pages shifts a row onto the next one.
  return { data: [...new Map(rows.map(r => [r.id, r])).values()], error: null };
};

/** Signed URLs by storage key. A chunk that fails leaves only its own keys out. */
export async function signMedia(keys: string[]): Promise<Record<string, string>> {
  const urls: Record<string, string> = {};
  await Promise.all(chunk(keys, 500).map(async part => {
    const { data, error } = await supabase.storage.from('capsule-media').createSignedUrls(part, 3600);
    if (error) reportError(error, { where: 'capsuleFetch.signMedia' });
    part.forEach((key, i) => {
      const url = data?.[i]?.signedUrl;
      if (url) urls[key] = url;
    });
  }));
  return urls;
}

/** Fresh links for one export batch. Throws if the request fails; unsigned keys are left out. */
export async function signForExport(keys: string[]): Promise<Record<string, string>> {
  const { data, error } = await supabase.storage.from('capsule-media').createSignedUrls(keys, 3600);
  if (error) throw error;
  const urls: Record<string, string> = {};
  keys.forEach((key, i) => {
    const url = data?.[i]?.signedUrl;
    if (url) urls[key] = url;
  });
  return urls;
}

/** The true number of items, hidden or not. */
const count = async (id: string) => supabase.rpc('capsule_media_count', { p_capsule_id: id });
const mine = async (id: string) => supabase.rpc('my_capsule_media_count', { p_capsule_id: id });
const awards = (id: string) => fetchAwardsData(id, sessionStore.get()?.user.id);

const queries = { core, media, count, mine, awards };
type Queries = typeof queries;
type Name = keyof Queries;

// Asked for as a card is tapped, so the answers are in by the time the opening
// animation lands. Each is used once, by the same user, within a few seconds.
const EARLY_MS = 5000;
let early: { id: string; userId?: string; at: number; results: Partial<Record<Name, Promise<any>>> } | null = null;

export function prefetchCapsule(id: string) {
  const results: Partial<Record<Name, Promise<any>>> = {};
  for (const name of Object.keys(queries) as Name[]) {
    const result = queries[name](id) as Promise<any>;
    result.catch(() => {}); // whoever takes it handles the failure
    results[name] = result;
  }
  early = { id, userId: sessionStore.get()?.user.id, at: Date.now(), results };
}

/** Runs one of the capsule screen's queries, or picks up the one already on its way. */
export function capsuleQuery<K extends Name>(name: K, id: string, fresh = false): ReturnType<Queries[K]> {
  const e = early;
  if (!fresh && e?.id === id && e.userId === sessionStore.get()?.user.id && Date.now() - e.at < EARLY_MS) {
    const result = e.results[name];
    delete e.results[name];
    if (result) return result as ReturnType<Queries[K]>;
  }
  return queries[name](id) as ReturnType<Queries[K]>;
}
