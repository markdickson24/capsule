import { useSyncExternalStore } from 'react';
import { openingState } from '../../lib/openingState';

/** True while the cold-start animation covers the app (lib/openingState.ts). */
export function useOpeningHeld(): boolean {
  return useSyncExternalStore(openingState.subscribe, openingState.isHolding, openingState.isHolding);
}
