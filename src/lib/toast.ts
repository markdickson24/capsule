// Tiny global toast: a module-level current message + pub/sub, rendered once by
// <ToastHost> near the app root so it overlays every screen and survives the
// navigation that happens right after an upload completes. Call toast.show(...)
// for a confirmation or toast.error(...) for a failure, from anywhere (including non-component code).

export type ToastAction = { label: string; onPress: () => void };
export type ToastKind = 'success' | 'error';
export type Toast = { id: number; message: string; kind: ToastKind; action?: ToastAction };

let current: Toast | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

function present(kind: ToastKind, message: string, action?: ToastAction) {
  current = { id: ++seq, message, kind, action };
  notify();
}

export const toast = {
  get: (): Toast | null => current,

  /**
   * Show a transient confirmation. The host animates it in and auto-dismisses.
   * Pass `action` (e.g. { label: 'Undo', onPress }) for a tappable next step —
   * tapping it dismisses the toast immediately, same as the auto-dismiss.
   */
  show(message: string, action?: ToastAction) {
    present('success', message, action);
  },

  /** Same as `show`, but drawn as a failure (red alert icon, not the checkmark). */
  error(message: string, action?: ToastAction) {
    present('error', message, action);
  },

  /** Cleared by the host once its dismiss animation finishes. */
  clear() {
    current = null;
    notify();
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};
