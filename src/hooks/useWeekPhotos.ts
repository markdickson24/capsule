import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { signCovers, SignedCover } from '../lib/capsuleCover';
import { stripKeys, StripItem } from '../lib/groupWeek';
import { reportError } from '../lib/sentry';

export interface WeekPhotos { total: number; covers: SignedCover[] }

const PAGE = 10;
// A few more than a row shows, so blocked people's items can be dropped.
const PER_CAPSULE = 8;
// Just past signCovers' reuse window, so the refetch signs again.
const REFRESH_MS = 50 * 60 * 1000 + 1000;

/**
 * One query for a page of rows. The limit is per capsule, so a big week can't
 * starve the others. `recent` needs its own name: ordering `media` would order
 * the count as well, which is an error.
 */
async function fetchPage(ids: string[], blocked: ReadonlySet<string>): Promise<Record<string, WeekPhotos> | null> {
  const { data, error } = await supabase
    .from('capsules')
    .select('id, total:media!media_capsule_id_fkey(count), recent:media!media_capsule_id_fkey(id, storage_key, thumbnail_key, media_type, uploader_id)')
    .in('id', ids)
    // Privacy: media is only ever requested for unlocked capsules.
    .eq('status', 'unlocked')
    .order('uploaded_at', { referencedTable: 'recent', ascending: false })
    .limit(PER_CAPSULE, { referencedTable: 'recent' });
  if (error || !data) {
    if (error) reportError(error, { where: 'useWeekPhotos' });
    return null;
  }
  const rows = (data as unknown as { id: string; total: { count: number }[]; recent: StripItem[] }[])
    .map(row => ({ id: row.id, total: row.total?.[0]?.count ?? 0, keys: stripKeys(row.recent ?? [], blocked) }));
  const signed = await signCovers(rows.flatMap(row => row.keys));
  return Object.fromEntries(rows.map(row =>
    [row.id, { total: row.total, covers: row.keys.flatMap(key => signed.get(key) ?? []) }]));
}

/** Counts and thumbnails for the week rows, a page at a time as the list reaches them. */
export function useWeekPhotos(ids: string[], blocked: ReadonlySet<string>) {
  const [pages, setPages] = useState(1);
  const [round, setRound] = useState(0);
  const blockedKey = [...blocked].sort().join(',');
  const version = `${round}:${blockedKey}`;
  const [loaded, setLoaded] = useState<{ blockedKey: string; byId: Record<string, WeekPhotos> }>({ blockedKey, byId: {} });
  const asked = useRef(new Map<string, string>());
  const wanted = ids.slice(0, pages * PAGE).join(',');

  useEffect(() => {
    const missing = wanted.split(',').filter(id => id && asked.current.get(id) !== version);
    const userId = sessionStore.get()?.user?.id;
    for (let from = 0; from < missing.length; from += PAGE) {
      const page = missing.slice(from, from + PAGE);
      page.forEach(id => asked.current.set(id, version));
      // A page that failed is asked for again next time.
      const forget = () => page.forEach(id => asked.current.delete(id));
      fetchPage(page, blocked)
        .then(byId => {
          if (!byId) return forget();
          if (sessionStore.get()?.user?.id !== userId) return;
          setLoaded(prev => ({ blockedKey, byId: { ...(prev.blockedKey === blockedKey ? prev.byId : {}), ...byId } }));
        })
        .catch(e => { forget(); reportError(e, { where: 'useWeekPhotos' }); });
    }
  }, [wanted, version]);

  useEffect(() => {
    const timer = setTimeout(() => setRound(n => n + 1), REFRESH_MS);
    return () => clearTimeout(timer);
  }, [round]);

  return {
    // Pictures picked under another block list could show a now-blocked uploader.
    photos: loaded.blockedKey === blockedKey ? loaded.byId : {},
    show: useCallback((index: number) => setPages(n => Math.max(n, Math.floor(index / PAGE) + 1)), []),
    reload: useCallback(() => setRound(n => n + 1), []),
  };
}
