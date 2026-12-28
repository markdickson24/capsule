// Classifies the two media errors Sentry kept reporting that aren't bugs:
//  - PHOTO_LIMIT_REACHED (REACT-NATIVE-F): the `enforce_photo_limit` trigger
//    rejected the `media` insert because the capsule is at its owner's cap.
//    The item is kept on the phone; a retry works only if the owner upgrades.
//  - PHPhotosErrorDomain 3164 (REACT-NATIVE-3): the iOS photo picker couldn't
//    download a picked item from iCloud (no network / iCloud throttled). The
//    picker promise rejects; before this it was an unhandled rejection with no
//    feedback to the user.
// No react-native import: Tier 0 tested in mediaErrors.test.ts.

export const PHOTO_LIMIT_ERROR = 'PHOTO_LIMIT_REACHED';

function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return typeof err === 'string' ? err : '';
}

/** True when an upload failed because the capsule is already full. */
export function isPhotoLimitError(err: unknown): boolean {
  return messageOf(err).includes(PHOTO_LIMIT_ERROR);
}

/** True when the iOS photo picker failed to fetch an iCloud-only asset. */
export function isICloudPickerError(err: unknown): boolean {
  return /PHPhotosErrorDomain error 3164/.test(messageOf(err));
}

export const ICLOUD_PICKER_MESSAGE =
  "Couldn't load that from iCloud. Check your connection and try again.";
export const PICKER_FAILED_MESSAGE = "Couldn't open that one. Try a different one.";

/** Toast copy for a rejected photo-picker call. */
export function pickerErrorMessage(err: unknown): string {
  return isICloudPickerError(err) ? ICLOUD_PICKER_MESSAGE : PICKER_FAILED_MESSAGE;
}

export type UploadRefusal = 'full' | 'closed' | 'gone';

/** Storage and PostgREST both answer an RLS refusal with this wording. */
export function isRlsError(err: unknown): boolean {
  return /row-level security/i.test(messageOf(err));
}

/** The object is already there: an earlier try landed. */
export function isStorageDuplicateError(err: unknown): boolean {
  if ((err as { statusCode?: unknown } | null)?.statusCode === '409') return true;
  return /"statusCode"\s*:\s*"?409|\bDuplicate\b|already exists/i.test(messageOf(err));
}

/** The media row with this task's id is already there. */
export function isMediaDuplicateError(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === '23505' && /media_pkey/.test(messageOf(err));
}

/**
 * Why RLS refused an upload, from the capsule row the user can (or can't) see.
 * Null means no known reason: treat it as an ordinary failure.
 */
export function refusalForCapsule(
  capsule: { contribution_start_at: string | null; contribution_lock_at: string | null } | null,
  now: number,
): { refusal: UploadRefusal } | { notBefore: number } | null {
  if (!capsule) return { refusal: 'gone' };
  const start = capsule.contribution_start_at ? Date.parse(capsule.contribution_start_at) : 0;
  if (start > now) return { notBefore: start };
  if (capsule.contribution_lock_at && Date.parse(capsule.contribution_lock_at) <= now) {
    return { refusal: 'closed' };
  }
  return null;
}

/**
 * End-of-batch toast for the upload queue. Null when nothing happened.
 * `failed` is true when any item didn't make it, so the queue shows an error toast.
 * Refused items are kept on the phone, and the wording says so.
 */
export function uploadBatchToast(
  added: number,
  failed: number,
  full: number,
  closed = 0,
): { message: string; failed: boolean } | null {
  const noun = (n: number) => (n === 1 ? 'memory' : 'memories');
  const parts: string[] = [];
  if (added > 0) parts.push(`${added} ${noun(added)} added`);
  if (failed > 0) parts.push(added > 0 ? `${failed} failed` : 'Upload failed. Tap it to try again.');
  for (const [n, short, long] of [
    [full, 'full', 'full'],
    [closed, 'closed', 'closed to new photos'],
  ] as const) {
    if (n === 0) continue;
    parts.push(
      parts.length > 0
        ? `${n} kept on your phone. The capsule is ${short}`
        : `This capsule is ${long}. ${n} ${noun(n)} ${n === 1 ? 'is' : 'are'} kept on your phone`,
    );
  }
  if (parts.length === 0) return null;
  return { message: parts.join(' · '), failed: failed > 0 || full > 0 || closed > 0 };
}
