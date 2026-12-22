import { useCallback, useRef } from 'react';

/**
 * Closes a sheet, then runs the action once its Modal is gone (iOS can't put a
 * second Modal, picker or share sheet over one that is leaving). Pass `flush`
 * as the Sheet's `onClosed`; the timer covers a Modal that unmounts without
 * reporting its dismissal.
 */
export function useAfterClose(onClose: () => void) {
  const pending = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    const run = pending.current;
    pending.current = null;
    run?.();
  }, []);
  const closeThen = useCallback((run: () => void) => {
    if (pending.current) return;
    pending.current = run;
    timer.current = setTimeout(flush, 600);
    onClose();
  }, [onClose, flush]);
  return { closeThen, flush };
}
