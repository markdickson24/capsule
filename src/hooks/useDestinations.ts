import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { reportError } from '../lib/sentry';
import { pickerOrder, refusalLabel, type Destination, type LoadState } from '../lib/previewDestination';
import { destinationCache } from '../lib/destinationCache';
import { useLoadingTimeout } from './useLoadingTimeout';

/**
 * The capsules a shot can go to, in picker order, with their media counts.
 * Loads only when `reload()` is called. A reload over a list that is already up
 * keeps that list on screen, and keeps it if the reload fails, unless the list
 * lacks `targetCapsuleId` (just created, or unlocked since): then it is out of
 * date and loads afresh. With no answer and no list up, the last saved list is
 * used; without one, `onLoaded` still gets an explicit target.
 * `keepOpenedTarget` keeps an already-open target in the list.
 */
export function useDestinations(
  targetCapsuleId?: string,
  onLoaded?: (preselected: Set<string>) => void,
  { keepOpenedTarget = false }: { keepOpenedTarget?: boolean } = {},
) {
  const [capsules, setCapsules] = useState<Destination[]>([]);
  const [load, setLoad] = useState<LoadState>('loading');
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(load === 'loading');
  const [counts, setCounts] = useState<Record<string, number>>({});

  // Only the newest request may write; unmounting retires them all.
  const latest = useRef(0);
  useEffect(() => () => { latest.current++; }, []);

  // `reload` is stable, so it reads these as they are when the answer arrives.
  const current = useRef({ targetCapsuleId, onLoaded, load, capsules, keepOpenedTarget });
  current.current = { targetCapsuleId, onLoaded, load, capsules, keepOpenedTarget };
  // `onLoaded` picks the ticks once; a later list must not undo the user's.
  const listShown = useRef(false);
  // The last request the server answered, so a slow cache read can't overwrite it.
  const answered = useRef(0);

  function show(rows: Destination[]) {
    const { targetCapsuleId: target, onLoaded, keepOpenedTarget } = current.current;
    const userId = sessionStore.get()?.user.id;
    const now = Date.now();
    const list = rows
      .filter(c => c.status !== 'unlocked' || (keepOpenedTarget && c.id === target))
      .map(c => ({ ...c, refusal: refusalLabel(c, userId, now) }));
    const usable = list.filter(c => !c.refusal);
    const preselected = new Set(
      target
        ? (list.some(c => c.id === target && c.refusal) ? [] : [target])
        : usable.length === 1 ? [usable[0].id] : [],
    );
    setCapsules(pickerOrder(list, preselected, now));
    if (!listShown.current) onLoaded?.(preselected);
    listShown.current = true;
    setLoad('ready');
    return list;
  }

  async function fallBack(request: number) {
    const userId = sessionStore.get()?.user.id;
    const rows = userId ? await destinationCache.load(userId) : null;
    if (request !== latest.current || answered.current === request) return;
    if (sessionStore.get()?.user.id !== userId || current.current.load === 'ready') return;
    const { targetCapsuleId: target, onLoaded, keepOpenedTarget } = current.current;
    const usable = rows?.filter(c => c.status !== 'unlocked' || (keepOpenedTarget && c.id === target));
    if (usable?.length && (!target || usable.some(c => c.id === target))) {
      show(usable);
      return;
    }
    setLoad('error');
    if (target && !listShown.current) onLoaded?.(new Set([target]));
  }

  // After the list is up: a count that fails is just left out.
  function loadCounts(list: Destination[], request: number) {
    list.forEach(async ({ id }) => {
      try {
        const { data } = await supabase.rpc('capsule_media_count', { p_capsule_id: id });
        if (request !== latest.current) return;
        if (typeof data === 'number') setCounts(prev => ({ ...prev, [id]: data }));
      } catch (e) {
        reportError(e, { where: 'useDestinations.loadCounts' });
      }
    });
  }

  async function fetchCapsules() {
    const request = ++latest.current;
    const { load, capsules, targetCapsuleId: target } = current.current;
    if (load !== 'ready' || (target !== undefined && !capsules.some(c => c.id === target))) {
      // A request already waiting doesn't shorten this one's timeout.
      resetTimeout();
      setLoad('loading');
    }
    try {
      const session = sessionStore.get();
      if (!session) throw new Error('No session');
      const { data, error } = await supabase
        .from('capsule_members')
        .select('capsule_id, capsules(id, title, status, owner_id, cover_key, unlock_at, unlock_mode, from_schedule, contribution_start_at, contribution_lock_at, group:groups!capsules_group_id_fkey(member_limit, photo_limit), owner:users!capsules_owner_id_fkey(subscription_tier))')
        .eq('user_id', session.user.id)
        .not('joined_at', 'is', null)
        .in('role', ['owner', 'contributor']);
      if (request !== latest.current) return;
      if (error || !data) throw error ?? new Error('No capsule data');

      const rows = (data as unknown as { capsules: Destination | null }[])
        .flatMap(row => (row.capsules ? [row.capsules] : []));
      if (sessionStore.get()?.user.id !== session.user.id) return;
      answered.current = request;
      destinationCache.save(session.user.id, rows);
      loadCounts(show(rows), request);
    } catch (e) {
      if (request !== latest.current) return;
      reportError(e, { where: 'useDestinations.fetchCapsules' });
      await fallBack(request);
    }
  }

  const reload = useCallback(() => {
    fetchCapsules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A request that never answers must not leave the button disabled for good.
  useEffect(() => {
    if (timedOut && current.current.load === 'loading') fallBack(latest.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timedOut]);

  return { load, capsules, counts, reload };
}
