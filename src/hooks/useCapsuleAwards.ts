import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { cache } from '../lib/cache';
import { sessionStore } from '../lib/sessionStore';
import { randomUUID } from '../lib/uuid';
import { reportError } from '../lib/sentry';
import { haptics } from '../lib/haptics';
import { toast } from '../lib/toast';
import { fetchAwardsData, CategoryUI, CurrentVote, WinnerRow } from '../lib/awardsData';
import { AwardsPhase, awardsPhase, upvoteThreshold } from '../lib/awardsPhase';
import { useLoadingTimeout } from './useLoadingTimeout';
import type { SuperlativeTargetType } from '../types/database';

export type { AwardsPhase };

export const SUGGEST_MIN = 3;
export const SUGGEST_MAX = 80;

type Data = { categories: CategoryUI[]; winners: WinnerRow[] };

/**
 * A capsule's awards: data, realtime and every write. Mounted by the capsule
 * screen so `phase` can drive its main button; AwardsSheet is presentation.
 * Each mutation resolves to an error message, or null on success.
 */
export function useCapsuleAwards({ capsuleId, opened, closesAt, finalizedAt, memberCount }: {
  capsuleId: string; opened: boolean; closesAt: string | null; finalizedAt: string | null; memberCount: number;
}) {
  const userId = sessionStore.get()?.user.id;
  const [data, setData] = useState<Data | null>(() => cache.get<Data>(`awards:${capsuleId}`) ?? null);
  const [failed, setFailed] = useState(false);
  // True once a fetch that began after finalization has answered; until then
  // cached "no winners" must not read as "No votes were cast".
  const [settled, setSettled] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const busy = useRef(new Set<string>());
  const seq = useRef(0);
  const [tick, setTick] = useState(0);

  const loading = opened && !data && !failed;
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(loading);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    const result = await fetchAwardsData(capsuleId, userId).catch(() => null);
    if (mine !== seq.current) return; // a newer fetch owns the state
    if (result) {
      setData(result);
      setFailed(false);
      if (finalizedAt) setSettled(true);
    } else {
      setFailed(true);
    }
  }, [capsuleId, userId, finalizedAt]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  const retry = useCallback(() => {
    resetTimeout();
    setFailed(false);
    refreshRef.current();
  }, [resetTimeout]);

  // Also refetches when finalization arrives through the screen's capsule row.
  useEffect(() => {
    if (!opened) return;
    const cached = cache.get<Data>(`awards:${capsuleId}`);
    if (cached) setData(prev => prev ?? cached);
    refreshRef.current();
  }, [capsuleId, opened, finalizedAt]);

  const categoryIds = useRef(new Set<string>());
  categoryIds.current = new Set((data?.categories ?? []).map(c => c.id));

  useEffect(() => {
    if (!opened) return;
    // Unique per mount: supabase-js reuses channels by topic, and a second
    // CapsuleDetail for the same capsule would throw on the reused channel.
    const channel = supabase
      .channel(`awards-${capsuleId}-${randomUUID()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'superlative_categories', filter: `capsule_id=eq.${capsuleId}` },
        () => refreshRef.current(),
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'superlative_winners' },
        payload => {
          // No capsule_id on this table, so gate on our own categories.
          const id = (payload.new as { category_id?: string })?.category_id;
          if (id && categoryIds.current.has(id)) refreshRef.current();
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [capsuleId, opened]);

  // Re-render when voting closes. `tick` re-arms it: the delay is capped
  // because setTimeout is a 32-bit int and windows run up to 720h.
  useEffect(() => {
    if (!closesAt) return;
    const ms = new Date(closesAt).getTime() - Date.now();
    if (ms <= 0) return;
    const timer = setTimeout(() => setTick(t => t + 1), Math.min(ms + 250, 2_000_000_000));
    return () => clearTimeout(timer);
  }, [closesAt, tick]);

  const categories = data?.categories ?? [];
  const winners = data?.winners ?? [];
  const live = categories.filter(c => c.status === 'live');
  const pending = categories.filter(c => c.status === 'pending');
  const threshold = upvoteThreshold(memberCount);
  const phase = awardsPhase({
    opened, closesAt, finalizedAt, now: Date.now(),
    loaded: !!data, liveCount: live.length, winnerCount: winners.length,
  });

  const patch = useCallback((id: string, change: (c: CategoryUI) => CategoryUI) => {
    setData(prev => prev && { ...prev, categories: prev.categories.map(c => (c.id === id ? change(c) : c)) });
  }, []);

  const toggleUpvote = useCallback(async (c: CategoryUI): Promise<string | null> => {
    if (!userId || busy.current.has(c.id)) return null;
    busy.current.add(c.id);
    setBusyIds(new Set(busy.current));
    haptics.light();

    const was = c.i_upvoted;
    const flip = (up: boolean) => patch(c.id, x => (x.i_upvoted === up ? x
      : { ...x, i_upvoted: up, upvote_count: x.upvote_count + (up ? 1 : -1) }));
    flip(!was);

    const { error } = was
      ? await supabase.from('superlative_upvotes').delete().eq('category_id', c.id).eq('user_id', userId)
      : await supabase.from('superlative_upvotes').insert({ category_id: c.id, user_id: userId });

    busy.current.delete(c.id);
    setBusyIds(new Set(busy.current));

    let message: string | null = null;
    if (error) {
      flip(was);
      message = was ? 'Could not remove your upvote. Try again.' : 'Could not add your upvote. Try again.';
      toast.error(message);
      reportError(error, { where: 'useCapsuleAwards.toggleUpvote', extra: { categoryId: c.id } });
    }
    // An insert may have promoted the suggestion; an error needs a resync.
    await refreshRef.current();
    return message;
  }, [userId, patch]);

  const saveVote = useCallback(async (c: CategoryUI, vote: CurrentVote): Promise<string | null> => {
    if (!userId) return 'Not signed in.';
    const { error } = await supabase
      .from('superlative_votes')
      .upsert({ category_id: c.id, voter_id: userId, ...vote }, { onConflict: 'category_id,voter_id' });

    if (error) {
      // Name what we can: "try again" is wrong for a closed window or RLS.
      const raw = `${error.message ?? ''} ${error.code ?? ''}`;
      let message = 'Could not save your vote. Try again.';
      if (raw.includes('42501') || raw.toLowerCase().includes('permission denied')) {
        message = 'Voting is closed for this capsule.';
      } else if (raw.includes('row-level security') || raw.includes('violates')) {
        message = "That vote isn't allowed — voting may have closed.";
      }
      toast.error(message);
      reportError(error, { where: 'VoteSheet.save', extra: { categoryId: c.id, targetType: c.target_type } });
      return message;
    }

    haptics.success();
    patch(c.id, x => ({ ...x, my_vote: vote }));
    refreshRef.current();
    return null;
  }, [userId, patch]);

  const removeVote = useCallback(async (c: CategoryUI): Promise<string | null> => {
    if (!userId) return 'Not signed in.';
    const { error } = await supabase
      .from('superlative_votes')
      .delete()
      .eq('category_id', c.id)
      .eq('voter_id', userId);

    if (error) {
      const message = 'Could not remove your vote. Try again.';
      toast.error(message);
      reportError(error, { where: 'VoteSheet.removeVote', extra: { categoryId: c.id } });
      return message;
    }

    haptics.warning();
    patch(c.id, x => ({ ...x, my_vote: null }));
    refreshRef.current();
    return null;
  }, [userId, patch]);

  const suggest = useCallback(async (label: string, targetType: SuperlativeTargetType): Promise<string | null> => {
    const trimmed = label.trim();
    if (trimmed.length < SUGGEST_MIN || trimmed.length > SUGGEST_MAX) {
      return `Category must be ${SUGGEST_MIN}–${SUGGEST_MAX} characters.`;
    }
    const session = sessionStore.get();
    if (!session) return 'Not signed in.';
    const { error } = await supabase.from('superlative_categories').insert({
      capsule_id: capsuleId,
      suggested_by: session.user.id,
      label: trimmed,
      target_type: targetType,
    });
    if (error) {
      const message = 'Could not add the category. Please try again.';
      toast.error(message);
      reportError(error, { where: 'useCapsuleAwards.suggest', extra: { capsuleId } });
      return message;
    }
    refreshRef.current();
    return null;
  }, [capsuleId]);

  return {
    phase,
    categories,
    live,
    pending,
    winners,
    threshold,
    /** Live awards, or null while unknown. */
    awardsCount: opened && data ? live.length : null,
    /** Loaded, and nobody has suggested anything. */
    empty: !!data && categories.length === 0,
    loading: loading || (phase === 'winners' && !!finalizedAt && !settled && !failed && winners.length === 0),
    loadFailed: (!data && failed) || (loading && timedOut),
    busyIds,
    refresh,
    retry,
    toggleUpvote,
    saveVote,
    removeVote,
    suggest,
  };
}

export type CapsuleAwards = ReturnType<typeof useCapsuleAwards>;
