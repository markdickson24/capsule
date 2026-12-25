// The cold-start opening animation (components/brand/OpeningAnimation.tsx):
// whether it is still up, whether the app behind it is ready, and when to take
// it away. Module state, so it happens once per launch and never again on
// sign-in, sign-out or return from the background.

export const OPENING_MS = 2800;
export const FADE_MS = 250;
/** With Reduce Motion on, how long the still wordmark is held. */
export const REDUCED_HOLD_MS = 900;
/** From mount. The opening goes by now whatever else happened. */
export const FAILSAFE_MS = 8000;

export function shouldDismiss(s: { finished: boolean; ready: boolean; timedOut: boolean }): boolean {
  return s.timedOut || (s.finished && s.ready);
}

// 'idle' is a tree without an opening (component tests): nothing is held there.
type Phase = 'idle' | 'playing' | 'done';

let phase: Phase = 'idle';
let ready = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(fn => fn());

export const openingState = {
  /** Call before the first render, so anything mounting with the app is held. */
  begin() {
    if (phase !== 'idle') return;
    phase = 'playing';
    notify();
  },

  finish() {
    if (phase === 'done') return;
    phase = 'done';
    notify();
  },

  /**
   * True while the opening covers the app. Anything that would show above it (a
   * Modal, a system sheet) or expire unseen behind it waits for this to clear.
   */
  isHolding: () => phase === 'playing',
  isDone: () => phase === 'done',

  /** Auth has settled and the first real screen is decided. */
  setReady(value: boolean) {
    if (ready === value) return;
    ready = value;
    notify();
  },
  isReady: () => ready,

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },

  resetForTests() {
    phase = 'idle';
    ready = false;
    notify();
  },
};
