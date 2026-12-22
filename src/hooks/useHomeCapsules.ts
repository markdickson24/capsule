import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { cache } from '../lib/cache';
import { blockStore } from '../lib/blocks';
import { reportError } from '../lib/sentry';
import { signCovers } from '../lib/capsuleCover';
import { useCachedFetch } from './useCachedFetch';
import {
  toHomeCapsule, heroList, trayOrder, inviteFrom,
  HomeRow, HomeInviteRow, HomeCapsuleFull,
} from '../lib/homeCapsules';
import type { HomeCapsule, HomeInvite } from '../lib/homeTypes';

const COUNTS_KEY = 'home-counts';
const COVERS_KEY = 'home-covers';
// Signed URLs live 1 hour.
const COVER_TTL = 50 * 60 * 1000;
const MAX_TIMEOUT = 2 ** 31 - 1;

type Covers = Record<string, NonNullable<HomeCapsule['cover']>>;
type CoverCache = { ids: string; covers: Covers };

const currentUserId = () => sessionStore.get()?.user?.id ?? null;

// Both fetchers return [] on error: useCachedFetch has no error path, and a
// throw would surface as an unhandled rejection.
async function fetchRows(): Promise<HomeRow[]> {
  const userId = currentUserId();
  if (!userId) return [];

  // archived_at and role come from THIS USER's capsule_members row: archiving
  // is per-member ("hide from my feed").
  const { data, error } = await supabase
    .from('capsule_members')
    .select('capsule_id, archived_at, role, capsules(id, owner_id, title, description, status, unlock_at, unlock_mode, contribution_start_at, contribution_lock_at, created_at, unlocked_at, owner_preview_locked, cover_key, owner:users!capsules_owner_id_fkey(subscription_tier), capsule_members(joined_at, user:users!capsule_members_user_id_fkey(id, display_name, avatar_url)))')
    .eq('user_id', userId)
    .not('joined_at', 'is', null);

  if (error || !data) {
    if (error) reportError(error, { where: 'useHomeCapsules.rows' });
    return [];
  }

  return (data as any[])
    .filter(row => row.capsules)
    .map(row => ({ ...row.capsules, archived_at: row.archived_at, role: row.role }));
}

async function fetchInviteRows(): Promise<HomeInviteRow[]> {
  const userId = currentUserId();
  if (!userId) return [];

  const { data, error } = await supabase
    .from('capsule_members')
    .select('capsule_id, capsules(id, title, owner_id, owner:users!capsules_owner_id_fkey(id, display_name))')
    .eq('user_id', userId)
    .is('joined_at', null)
    .is('archived_at', null)
    .neq('role', 'owner');

  if (error || !data) {
    if (error) reportError(error, { where: 'useHomeCapsules.invites' });
    return [];
  }
  return data as unknown as HomeInviteRow[];
}

/** Item counts for locked capsules. A failed one is left out. */
async function fetchCounts(ids: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  await Promise.all(ids.map(async id => {
    const { data, error } = await supabase.rpc('capsule_media_count', { p_capsule_id: id });
    if (error) reportError(error, { where: 'useHomeCapsules.count' });
    else if (typeof data === 'number') out[id] = data;
  }));
  return out;
}

/**
 * Newest visible picture per opened capsule. null = the fetch failed. Photos
 * from before thumbnails existed fall back to the original (~0.5 MB, disk-cached
 * by storage key); a video without a thumbnail has nothing to show.
 */
async function fetchCovers(ids: string[]): Promise<Covers | null> {
  const { data, error } = await supabase
    .from('capsules')
    .select('id, media!media_capsule_id_fkey(uploader_id, media_type, storage_key, thumbnail_key, uploaded_at)')
    .in('id', ids)
    // Privacy: media is only ever requested for unlocked capsules.
    .eq('status', 'unlocked')
    .or('thumbnail_key.not.is.null,media_type.eq.photo', { referencedTable: 'media' })
    .order('uploaded_at', { referencedTable: 'media', ascending: false })
    .limit(5, { referencedTable: 'media' });
  if (error || !data) {
    if (error) reportError(error, { where: 'useHomeCapsules.covers' });
    return null;
  }

  const picks: { id: string; key: string }[] = [];
  for (const capsule of data as any[]) {
    const item = (capsule.media ?? []).find((m: any) => !blockStore.has(m.uploader_id));
    if (item) picks.push({ id: capsule.id, key: item.thumbnail_key ?? item.storage_key });
  }
  if (picks.length === 0) return {};

  const { data: signed, error: signError } = await supabase.storage
    .from('capsule-media')
    .createSignedUrls(picks.map(p => p.key), 3600);
  if (signError || !signed) {
    if (signError) reportError(signError, { where: 'useHomeCapsules.sign' });
    return null;
  }

  const covers: Covers = {};
  picks.forEach((p, i) => {
    const url = signed[i]?.signedUrl;
    if (url) covers[p.id] = { url, cacheKey: p.key };
  });
  return covers;
}

export function useHomeCapsules(): {
  rows: HomeRow[] | null;
  capsules: HomeCapsuleFull[];
  archived: HomeRow[];
  invites: HomeInvite[];
  /** Signed owner covers by storage key, archived capsules' included. */
  ownerCovers: Record<string, NonNullable<HomeCapsule['cover']>>;
  loading: boolean;
  refresh: (force?: boolean) => Promise<void>;
} {
  const { data: rows, loading, refresh: refreshRows } = useCachedFetch<HomeRow[]>('capsules', fetchRows);
  const { data: inviteRows, refresh: refreshInvites } = useCachedFetch<HomeInviteRow[]>('home-invites', fetchInviteRows);

  const [counts, setCounts] = useState<Record<string, number>>(
    () => cache.get<Record<string, number>>(COUNTS_KEY) ?? {},
  );
  const [covers, setCovers] = useState<Covers>(
    () => cache.get<CoverCache>(COVERS_KEY, COVER_TTL)?.covers ?? {},
  );
  // Keyed by storage key, so a removed or replaced cover drops out by itself.
  const [ownerCovers, setOwnerCovers] = useState<Covers>({});
  const [tick, setTick] = useState(0);         // a start / close date passed
  const [coverEpoch, setCoverEpoch] = useState(0); // focus or block-list change
  const [blockEpoch, setBlockEpoch] = useState(0);
  const countsRequest = useRef(0);
  const coversRequest = useRef(0);

  useEffect(() => blockStore.subscribe(() => {
    cache.invalidate(COVERS_KEY);
    setBlockEpoch(n => n + 1);
    setCoverEpoch(n => n + 1);
  }), []);

  // Accepting, declining or receiving an invite elsewhere. Refetching never
  // invalidates a key, so this cannot loop.
  useEffect(() => {
    const onChange = () => { refreshInvites(true); };
    const subs = [cache.subscribe('capsules', onChange), cache.subscribe('notifications', onChange)];
    return () => subs.forEach(unsubscribe => unsubscribe());
  }, [refreshInvites]);

  // Re-checks the 50 min signed-URL TTL; a fresh cache makes this a no-op.
  useFocusEffect(useCallback(() => { setCoverEpoch(n => n + 1); }, []));

  const capsules = useMemo(() => {
    const now = Date.now();
    return (rows ?? [])
      .filter(r => !r.archived_at)
      .map(r => toHomeCapsule(r, {
        mediaCount: counts[r.id] ?? null,
        cover: covers[r.id] ?? null,
        ownerCover: r.cover_key && !blockStore.has(r.owner_id) ? ownerCovers[r.cover_key] ?? null : null,
      }, now));
  }, [rows, counts, covers, ownerCovers, tick, blockEpoch]);

  const archived = useMemo(() => (rows ?? []).filter(r => r.archived_at), [rows]);

  const invites = useMemo(
    () => (inviteRows ?? []).flatMap(r =>
      r.capsules && !blockStore.has(r.capsules.owner_id) ? [inviteFrom({ ...r, capsules: r.capsules })] : []),
    [inviteRows, blockEpoch],
  );

  // Phase and canAdd are time-dependent: rebuild when the next boundary passes.
  useEffect(() => {
    const now = Date.now();
    const next = (rows ?? [])
      .flatMap(r => [r.contribution_start_at, r.contribution_lock_at])
      .map(iso => (iso ? new Date(iso).getTime() : NaN))
      .filter(t => t > now);
    if (next.length === 0) return;
    const id = setTimeout(() => setTick(n => n + 1), Math.min(Math.min(...next) - now + 500, MAX_TIMEOUT));
    return () => clearTimeout(id);
  }, [rows, tick]);

  const now = Date.now();
  const countIds = heroList(capsules, now).map(c => c.id).join(',');
  const coverIds = trayOrder(capsules, now).filter(c => c.phase === 'opened').map(c => c.id).sort().join(',');

  // Runs after first paint, and again for every new `rows` (uploads invalidate
  // 'capsules', so counts stay current).
  useEffect(() => {
    const request = ++countsRequest.current;
    if (!countIds) return;
    const userId = currentUserId();
    fetchCounts(countIds.split(','))
      .then(fresh => {
        if (request !== countsRequest.current || currentUserId() !== userId) return;
        const merged = { ...cache.get<Record<string, number>>(COUNTS_KEY), ...fresh };
        cache.set(COUNTS_KEY, merged);
        setCounts(merged);
      })
      .catch(e => reportError(e, { where: 'useHomeCapsules.count' }));
  }, [rows, countIds]);

  useEffect(() => {
    const request = ++coversRequest.current;
    if (!coverIds) return;
    const cached = cache.get<CoverCache>(COVERS_KEY, COVER_TTL);
    if (cached?.ids === coverIds) { setCovers(cached.covers); return; }
    const userId = currentUserId();
    fetchCovers(coverIds.split(','))
      .then(fresh => {
        if (!fresh || request !== coversRequest.current || currentUserId() !== userId) return;
        cache.set(COVERS_KEY, { ids: coverIds, covers: fresh });
        setCovers(fresh);
      })
      .catch(e => reportError(e, { where: 'useHomeCapsules.covers' }));
  }, [rows, coverIds, coverEpoch]);

  // Archived ones too: their screen opens with the same cover.
  const coverKeys = (rows ?? []).flatMap(r => (r.cover_key ? [r.cover_key] : [])).sort().join(',');
  useEffect(() => {
    if (!coverKeys) return;
    const userId = currentUserId();
    let live = true;
    // signCovers reuses URLs that are still good.
    signCovers(coverKeys.split(','))
      .then(signed => {
        if (live && currentUserId() === userId) setOwnerCovers(Object.fromEntries(signed));
      })
      .catch(e => reportError(e, { where: 'useHomeCapsules.ownerCovers' }));
    return () => { live = false; };
  }, [rows, coverKeys, coverEpoch]);

  const refresh = useCallback(async (force?: boolean) => {
    cache.invalidate(COVERS_KEY); // re-pick and re-sign once the new rows land
    await Promise.all([refreshRows(force), refreshInvites(force)]);
  }, [refreshRows, refreshInvites]);

  return { rows, capsules, archived, invites, ownerCovers, loading, refresh };
}

/** A raw joined capsule, as returned in `rows` / `archived`. */
export type HomeCapsuleRow = HomeRow;
