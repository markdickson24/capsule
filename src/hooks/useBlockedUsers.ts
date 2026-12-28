import { useEffect, useState } from 'react';
import { blockStore } from '../lib/blocks';

/**
 * Returns the current user's blocked-id set, kept in sync with `blockStore`.
 * Refreshes from the server on mount and re-renders whenever a block changes
 * anywhere in the app. Use `ids.has(userId)` to filter content client-side.
 */
export function useBlockedUsers(): ReadonlySet<string> {
  const [ids, setIds] = useState<ReadonlySet<string>>(blockStore.get());

  useEffect(() => {
    const sync = () => setIds(blockStore.get());
    const unsubscribe = blockStore.subscribe(sync);
    sync(); // the list may have changed between render and subscribing
    blockStore.refresh();
    return unsubscribe;
  }, []);

  return ids;
}
