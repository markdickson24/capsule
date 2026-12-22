import { useEffect, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';

/**
 * Current time in ms, ticking every `intervalMs` while the screen is focused.
 * With `alignTo`, ticks land on whole intervals away from that instant, so a
 * minute countdown to it changes when the minute does instead of up to 59s late.
 */
export function useNow(intervalMs: number, alignTo?: number): number {
  const focused = useIsFocused();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!focused) return;
    let id: ReturnType<typeof setTimeout>;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      let delay = intervalMs;
      if (alignTo !== undefined && Number.isFinite(alignTo)) {
        delay = (((alignTo - t) % intervalMs) + intervalMs) % intervalMs || intervalMs;
      }
      // Land just past the boundary; timers can fire a few ms early.
      id = setTimeout(tick, delay + 20);
    };
    tick();
    return () => clearTimeout(id);
  }, [focused, intervalMs, alignTo]);

  return now;
}
