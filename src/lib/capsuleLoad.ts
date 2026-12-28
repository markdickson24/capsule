// Which of CapsuleDetailScreen's overlapping answers may still be applied.
// One counter for load(), another for fetchPhotos().

export type LoadOrder = {
  /** Requests started. */
  started: number;
  /** Newest request whose answer was applied. */
  applied: number;
  /** Requests up to here may have been answered from before the unlock. */
  staleUpTo: number;
};

export const newLoadOrder = (): LoadOrder => ({ started: 0, applied: 0, staleUpTo: -1 });
export const startLoad = (order: LoadOrder) => ++order.started;
export const markAnswered = (order: LoadOrder, gen: number) => { order.applied = Math.max(order.applied, gen); };
export const markUnlocked = (order: LoadOrder) => { order.staleUpTo = order.started; };

/** `status` is the fetched row's, or null when the load has no row. */
export function judgeLoad(order: LoadOrder, gen: number, status: string | null): 'apply' | 'drop' | 'reload' {
  if (gen < order.applied) return 'drop';
  // Applying it would lock the capsule again and replay the reveal.
  if (status !== null && status !== 'unlocked' && gen <= order.staleUpTo) return 'reload';
  return 'apply';
}

/** Before the unlock the photo rows were hidden, so that answer is an empty list. */
export const photosStale = (order: LoadOrder, gen: number) => gen < order.applied || gen <= order.staleUpTo;
