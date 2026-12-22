// Data for the Profile tab. State lives in the component (and the 'profile'
// cache entry, tagged with its user id), so nothing carries over to another user.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { cache } from '../lib/cache';
import { blockStore } from '../lib/blocks';
import { listFriends, FriendProfile } from '../lib/friends';
import { reportError } from '../lib/sentry';
import { signCovers } from '../lib/capsuleCover';
import { toast } from '../lib/toast';
import {
  openedCapsules, chooseSealed, pickTiles, buildSections, isStale,
  OpenedCapsule, ProfileCapsuleRow, SealedChoice, SectionMedia,
} from '../lib/profileTimeline';

const PAGE = 10;
// More than the 3 shown, so blocked uploaders don't leave a mosaic short.
const CANDIDATES = 12;
// Signed URLs live 1 hour.
const RESIGN_AFTER = 50 * 60 * 1000;
const REFRESH_FAILED = "Couldn't refresh your profile. Try again.";

const currentUserId = () => sessionStore.get()?.user?.id ?? null;

/** The block list, re-rendering when it changes. */
export function useBlockedIds(): ReadonlySet<string> {
  const [blocked, setBlocked] = useState(() => blockStore.get());
  useEffect(() => {
    setBlocked(blockStore.get());
    return blockStore.subscribe(() => setBlocked(blockStore.get()));
  }, []);
  return blocked;
}

export type ProfileRecord = {
  id: string;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  show_sealed_countdown: boolean;
  show_memories_timeline: boolean;
};

export type ProfileHeaderData = {
  userId: string;
  profile: ProfileRecord;
  /** null = the friends query failed. */
  friends: FriendProfile[] | null;
};

const cachedHeader = () => {
  const hit = cache.get<ProfileHeaderData>('profile');
  return hit && hit.userId === currentUserId() ? hit : null;
};

/** My profile row and friends, under the 'profile' cache key other screens invalidate. */
export function useProfileHeader() {
  const [data, setData] = useState<ProfileHeaderData | null>(cachedHeader);
  const [failed, setFailed] = useState(false);
  const dataRef = useRef(data);
  dataRef.current = data;
  const request = useRef(0);

  const load = useCallback(async () => {
    const userId = currentUserId();
    if (!userId) return;
    const id = ++request.current;
    try {
      const [res, friends] = await Promise.all([
        supabase
          .from('users')
          .select('id, display_name, bio, avatar_url, show_sealed_countdown, show_memories_timeline')
          .eq('id', userId)
          .single(),
        listFriends().catch(e => {
          reportError(e, { where: 'useProfileHeader.friends' });
          return null;
        }),
      ]);
      if (res.error) throw res.error;
      if (id !== request.current || currentUserId() !== userId) return;
      const next: ProfileHeaderData = { userId, profile: res.data as ProfileRecord, friends };
      // A failed friends query is not cached, so the next focus tries again.
      if (friends) cache.set('profile', next);
      setData(next);
      setFailed(false);
    } catch (e) {
      if (id !== request.current) return;
      reportError(e, { where: 'useProfileHeader.profile' });
      if (dataRef.current?.userId === userId) toast.error(REFRESH_FAILED);
      else setFailed(true);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    const hit = cachedHeader();
    if (hit) setData(hit);
    else load();
  }, [load]));

  useEffect(() => cache.subscribe('profile', () => { load(); }), [load]);

  const retry = useCallback(() => { setFailed(false); return load(); }, [load]);

  return { data: data && data.userId === currentUserId() ? data : null, failed, retry, refresh: load };
}

type Snapshot = {
  userId: string;
  opened: OpenedCapsule[];
  /** How many of `opened` have had their media loaded. */
  loaded: number;
  media: Record<string, SectionMedia>;
  sealed: SealedChoice | null;
  sealedCount: number | null;
  loadedAt: number;
};

async function fetchRows(userId: string): Promise<ProfileCapsuleRow[]> {
  const { data, error } = await supabase
    .from('capsule_members')
    .select('archived_at, capsules(id, owner_id, cover_key, title, status, unlock_at, unlock_mode, contribution_start_at, created_at, unlocked_at)')
    .eq('user_id', userId)
    .not('joined_at', 'is', null);
  if (error) throw error;
  return ((data ?? []) as any[])
    .filter(r => r.capsules)
    .map(r => ({ ...r.capsules, archived_at: r.archived_at }));
}

/** One page of opened capsules: total media count plus signed tiles, one signing call. */
async function fetchPage(ids: string[]): Promise<Record<string, SectionMedia>> {
  const { data, error } = await supabase
    .from('capsules')
    .select('id, total:media!media_capsule_id_fkey(count), items:media!media_capsule_id_fkey(id, uploader_id, media_type, storage_key, thumbnail_key, uploaded_at)')
    .in('id', ids)
    // Privacy: media rows are only ever requested for unlocked capsules.
    .eq('status', 'unlocked')
    .or('media_type.eq.photo,thumbnail_key.not.is.null', { referencedTable: 'items' })
    .order('uploaded_at', { referencedTable: 'items', ascending: false })
    .limit(CANDIDATES, { referencedTable: 'items' });
  if (error) throw error;

  const rows = ((data ?? []) as any[]).map(c => ({
    id: c.id as string,
    total: (c.total?.[0]?.count ?? null) as number | null,
    picks: pickTiles(c.items ?? [], blockStore.get()),
  }));

  const keys = rows.flatMap(r => r.picks.map(p => p.key));
  const urls: (string | null)[] = [];
  if (keys.length > 0) {
    const { data: signed, error: signError } = await supabase.storage
      .from('capsule-media')
      .createSignedUrls(keys, 3600);
    if (signError || !signed) throw signError ?? new Error('Signing failed');
    keys.forEach((_, i) => urls.push(signed[i]?.signedUrl || null));
  }

  const out: Record<string, SectionMedia> = {};
  let i = 0;
  for (const r of rows) {
    out[r.id] = {
      total: r.total,
      tiles: r.picks.flatMap(p => {
        const url = urls[i++];
        return url ? [{ ...p, url }] : [];
      }),
    };
  }
  return out;
}

/**
 * Pages from `from` until at least `minLoaded` capsules are covered and something
 * new is visible, so a page of empty capsules can't stall the scroll.
 */
async function fetchPages(opened: OpenedCapsule[], from: number, minLoaded: number) {
  const media: Record<string, SectionMedia> = {};
  let loaded = from;
  while (
    loaded < opened.length
    && (loaded < minLoaded
      || buildSections(opened.slice(from, loaded), media, blockStore.get(), Date.now()).length === 0)
  ) {
    const ids = opened.slice(loaded, loaded + PAGE).map(c => c.id);
    Object.assign(media, await fetchPage(ids));
    loaded += ids.length;
  }
  return { media, loaded };
}

/** Item count for the sealed card. null = unknown. */
async function fetchSealedCount(choice: SealedChoice | null): Promise<number | null> {
  if (choice?.kind !== 'dated') return null;
  const { data, error } = await supabase.rpc('capsule_media_count', { p_capsule_id: choice.id });
  if (error) {
    reportError(error, { where: 'useProfileTimeline.count' });
    return null;
  }
  return typeof data === 'number' ? data : null;
}

export function useProfileTimeline() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const snapshotRef = useRef<Snapshot | null>(null);
  const generation = useRef(0);
  const reloading = useRef(false);
  const moreBusy = useRef(false);
  const scheduled = useRef<ReturnType<typeof setTimeout> | null>(null);

  const mine = () => (snapshotRef.current?.userId === currentUserId() ? snapshotRef.current : null);

  const commit = (next: Snapshot) => {
    snapshotRef.current = next;
    setSnapshot(next);
  };

  /** Rebuilds everything loaded so far and swaps it in at once. */
  const reload = useCallback(async () => {
    const userId = currentUserId();
    if (!userId) return;
    const id = ++generation.current;
    reloading.current = true;
    try {
      const rows = await fetchRows(userId);
      const opened = openedCapsules(rows);
      const sealed = chooseSealed(rows, Date.now());
      const [pages, sealedCount] = await Promise.all([
        fetchPages(opened, 0, mine()?.loaded || PAGE),
        fetchSealedCount(sealed),
      ]);
      if (id !== generation.current || currentUserId() !== userId) return;
      commit({ userId, opened, ...pages, sealed, sealedCount, loadedAt: Date.now() });
      setFailed(false);
      setMoreFailed(false);
    } catch (e) {
      if (id !== generation.current) return;
      reportError(e, { where: 'useProfileTimeline.reload' });
      if (mine()) toast.error(REFRESH_FAILED);
      else setFailed(true);
    } finally {
      if (id === generation.current) reloading.current = false;
    }
  }, []);

  const loadMore = useCallback(async () => {
    const snap = mine();
    if (!snap || moreBusy.current || reloading.current || snap.loaded >= snap.opened.length) return;
    const id = generation.current;
    moreBusy.current = true;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const pages = await fetchPages(snap.opened, snap.loaded, snap.loaded + 1);
      // A reload that started meanwhile owns the list now.
      if (id !== generation.current || mine() !== snap) return;
      commit({ ...snap, loaded: pages.loaded, media: { ...snap.media, ...pages.media } });
    } catch (e) {
      reportError(e, { where: 'useProfileTimeline.loadMore' });
      if (id === generation.current) setMoreFailed(true);
    } finally {
      moreBusy.current = false;
      setLoadingMore(false);
    }
  }, []);

  // 'profile' and 'capsules' are often invalidated together: reload once.
  const scheduleReload = useCallback(() => {
    if (scheduled.current) clearTimeout(scheduled.current);
    scheduled.current = setTimeout(() => { reload(); }, 50);
  }, [reload]);

  useEffect(() => {
    const subs = [cache.subscribe('profile', scheduleReload), cache.subscribe('capsules', scheduleReload)];
    let blockedKey = [...blockStore.get()].sort().join();
    subs.push(blockStore.subscribe(() => {
      const next = [...blockStore.get()].sort().join();
      if (next === blockedKey) return;
      blockedKey = next;
      scheduleReload();
    }));
    return () => {
      subs.forEach(unsubscribe => unsubscribe());
      if (scheduled.current) clearTimeout(scheduled.current);
      generation.current++;
    };
  }, [scheduleReload]);

  useFocusEffect(useCallback(() => {
    const snap = mine();
    const target = snap?.sealed?.kind === 'dated' ? snap.sealed.targetAt : null;
    if (isStale(snap?.loadedAt ?? null, target, Date.now())) reload();
  }, [reload]));

  // Re-sign before the URLs expire, even if the tab stays open.
  const loadedAt = snapshot?.loadedAt;
  useEffect(() => {
    if (!loadedAt) return;
    const timer = setTimeout(() => { reload(); }, Math.max(0, loadedAt + RESIGN_AFTER - Date.now()));
    return () => clearTimeout(timer);
  }, [loadedAt, reload]);

  const retry = useCallback(() => { setFailed(false); return reload(); }, [reload]);

  const current = snapshot && snapshot.userId === currentUserId() ? snapshot : null;

  // Owner covers are signed after the list is up, and again with each reload.
  const [covers, setCovers] = useState<Record<string, { url: string; cacheKey: string }>>({});
  useEffect(() => {
    if (!snapshot) return;
    const keys = [...snapshot.opened.slice(0, snapshot.loaded), ...(snapshot.sealed ? [snapshot.sealed] : [])]
      .flatMap(c => (c.coverKey && !blockStore.has(c.ownerId ?? '') ? [c.coverKey] : []));
    let live = true;
    (keys.length ? signCovers(keys) : Promise.resolve(new Map()))
      .then(signed => { if (live) setCovers(Object.fromEntries(signed)); })
      .catch(e => reportError(e, { where: 'useProfileTimeline.covers' }));
    return () => { live = false; };
  }, [snapshot]);

  return {
    snapshot: current,
    covers,
    failed,
    hasMore: !!current && current.loaded < current.opened.length,
    loadingMore,
    moreFailed,
    loadMore,
    retry,
    refresh: reload,
  };
}
