import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

const CHECK_MS = 1000;

/**
 * For a sheet that can open over anything. iOS refuses to present a Modal while
 * another is up, and React Native never asks again: the sheet stays "visible"
 * with nothing on screen. This remounts it until iOS has really shown it, so it
 * appears once the other one has closed.
 *
 * Spread the result on the Sheet (`key` separately). `onBlocked` runs once per
 * opening, when it is clear something is in the way.
 */
export function useSheetRetry(wanted: boolean, onBlocked?: () => void) {
  const [attempt, setAttempt] = useState(0);
  const presented = useRef(false);
  const blocked = useRef(onBlocked);
  blocked.current = onBlocked;

  useEffect(() => {
    if (!wanted || Platform.OS !== 'ios') return;
    let refusals = 0;
    const timer = setInterval(() => {
      if (presented.current) return;
      refusals++;
      // The first may only be a busy moment.
      if (refusals === 2) blocked.current?.();
      setAttempt(n => n + 1);
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [wanted]);

  // Cleared by the dismissal, not by `wanted`: a sheet reopened while it slides
  // away is still up and won't report itself again.
  const onShown = useCallback(() => { presented.current = true; }, []);
  const onClosed = useCallback(() => { presented.current = false; }, []);
  return { key: attempt, handlers: { onShown, onClosed } };
}
