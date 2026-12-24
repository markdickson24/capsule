import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { sessionStore } from '../lib/sessionStore';
import { reportError } from '../lib/sentry';
import { pickerOrder, type Destination, type LoadState } from '../lib/previewDestination';
import { useLoadingTimeout } from './useLoadingTimeout';

/**
 * The capsules a shot can go to, in picker order, with their media counts.
 * Loads only when `reload()` is called. A reload over a list that is already up
 * keeps that list on screen, and keeps it if the reload fails, unless the list
 * lacks `targetCapsuleId` (just created, or unlocked since): then it is out of
 * date and loads afresh.
 */
export function useDestinations(targetCapsuleId?: string, onLoaded?: (preselected: Set<string>) => void) {
  const [capsules, setCapsules] = useState<Destination[]>([]);
  const [load, setLoad] = useState<LoadState>('loading');
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(load === 'loading');
  const [counts, setCounts] = useState<Record<string, number>>({});

  // Only the newest request may write; unmounting retires them all.
  const latest = useRef(0);
  useEffect(() => () => { latest.current++; }, []);

  // `reload` is stable, so it reads these as they are when the answer arrives.
  const current = useRef({ targetCapsuleId, onLoaded, load, capsules });
  current.current = { targetCapsuleId, onLoaded, load, capsules };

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
        .select('capsule_id, capsules(id, title, status, owner_id, cover_key, unlock_at, unlock_mode, from_schedule, group:groups!capsules_group_id_fkey(member_limit, photo_limit), owner:users!capsules_owner_id_fkey(subscription_tier))')
        .eq('user_id', session.user.id)
        .not('joined_at', 'is', null)
        .in('role', ['owner', 'contributor']);
      if (request !== latest.current) return;
      if (error || !data) throw error ?? new Error('No capsule data');

      const { targetCapsuleId, onLoaded } = current.current;
      const active = (data as unknown as { capsules: Destination | null }[])
        .flatMap(row => (row.capsules && row.capsules.status !== 'unlocked' ? [row.capsules] : []));
      const preselected = new Set(
        targetCapsuleId ? [targetCapsuleId] : active.length === 1 ? [active[0].id] : [],
      );
      setCapsules(pickerOrder(active, preselected, Date.now()));
      onLoaded?.(preselected);
      setLoad('ready');
      loadCounts(active, request);
    } catch (e) {
      if (request !== latest.current) return;
      reportError(e, { where: 'useDestinations.fetchCapsules' });
      setLoad(prev => (prev === 'ready' ? prev : 'error'));
    }
  }

  const reload = useCallback(() => {
    fetchCapsules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A request that never answers must not leave the button disabled for good.
  useEffect(() => {
    if (timedOut) setLoad(prev => (prev === 'loading' ? 'error' : prev));
  }, [timedOut]);

  return { load, capsules, counts, reload };
}
