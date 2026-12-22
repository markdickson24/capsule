import { useEffect, useState } from 'react';
import { signCovers, SignedCover } from '../lib/capsuleCover';
import { reportError } from '../lib/sentry';

/** Signed URLs for owner covers, by storage key. Fills in after the list is up. */
export function useCoverUrls(keys: (string | null | undefined)[]): Record<string, SignedCover> {
  const joined = keys.filter(Boolean).sort().join(',');
  const [covers, setCovers] = useState<Record<string, SignedCover>>({});
  useEffect(() => {
    if (!joined) return;
    let live = true;
    signCovers(joined.split(','))
      .then(signed => { if (live) setCovers(Object.fromEntries(signed)); })
      .catch(e => reportError(e, { where: 'useCoverUrls' }));
    return () => { live = false; };
  }, [joined]);
  return covers;
}
