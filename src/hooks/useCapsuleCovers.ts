import { useEffect, useState } from 'react';
import { signCovers, fetchPhotoCovers, SignedCover } from '../lib/capsuleCover';
import { chooseCovers, needsPhotoCover, ownerCoverKey, CoverSource } from '../lib/coverChoice';
import { sessionStore } from '../lib/sessionStore';
import { reportError } from '../lib/sentry';
import { useBlockedUsers } from './useBlockedUsers';

// Just past signCovers' reuse window, so the refetch signs again.
const REFRESH_MS = 50 * 60 * 1000 + 1000;

const currentUserId = () => sessionStore.get()?.user?.id ?? null;

/** Covers by capsule id, for any list of capsules. Fills in after the list is up. */
export function useCapsuleCovers(rows: CoverSource[] | null | undefined): Record<string, SignedCover> {
  const blocked = useBlockedUsers();
  const list = rows ?? [];
  // Callers pass a new array each render, so the effects depend on these strings.
  const keys = list.flatMap(r => ownerCoverKey(r, blocked) ?? []).sort().join(',');
  const photoIds = list.filter(r => needsPhotoCover(r, blocked)).map(r => r.id).sort().join(',');
  const blockedKey = [...blocked].sort().join(',');

  const [signed, setSigned] = useState<ReadonlyMap<string, SignedCover>>(() => new Map());
  const [photos, setPhotos] = useState<{ blockedKey: string; byId: Record<string, SignedCover> }>(
    () => ({ blockedKey, byId: {} }),
  );
  const [keyRound, setKeyRound] = useState(0);
  const [photoRound, setPhotoRound] = useState(0);

  useEffect(() => {
    if (!keys) return;
    const userId = currentUserId();
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    signCovers(keys.split(','))
      .then(fresh => {
        // Merged: a key that failed to sign keeps its previous URL.
        if (live && currentUserId() === userId) setSigned(prev => new Map([...prev, ...fresh]));
      })
      .catch(e => reportError(e, { where: 'useCapsuleCovers.sign' }))
      // Armed once the URLs are in, so they are old enough when it fires.
      .finally(() => { if (live) timer = setTimeout(() => setKeyRound(n => n + 1), REFRESH_MS); });
    return () => { live = false; clearTimeout(timer); };
  }, [keys, keyRound]);

  useEffect(() => {
    if (!photoIds) return;
    const userId = currentUserId();
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    fetchPhotoCovers(photoIds.split(','))
      .then(byId => {
        if (byId && live && currentUserId() === userId) setPhotos({ blockedKey, byId });
      })
      .catch(e => reportError(e, { where: 'useCapsuleCovers.photos' }))
      .finally(() => { if (live) timer = setTimeout(() => setPhotoRound(n => n + 1), REFRESH_MS); });
    return () => { live = false; clearTimeout(timer); };
  }, [photoIds, blockedKey, photoRound]);

  // Photos picked under another block list could show a now-blocked uploader.
  return chooseCovers(list, signed, photos.blockedKey === blockedKey ? photos.byId : {}, blocked);
}
