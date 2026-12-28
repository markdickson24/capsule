import * as ImagePicker from 'expo-image-picker';
import { assetDurationMs } from './mediaDuration';
import { pickerErrorMessage, isICloudPickerError } from './mediaErrors';
import { reportError } from './sentry';
import { toast } from './toast';
import { takenAtFromExif } from './takenAt';
import type { PendingMedia } from '../types/navigation';

/** Photos and videos from the library, ready for Preview; null when cancelled or failed. */
export async function pickMedia(where: string): Promise<PendingMedia[] | null> {
  // No permission prompt: launchImageLibraryAsync uses the iOS PHPicker (and the
  // Android Photo Picker), which run out-of-process.
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    allowsMultipleSelection: true,
    quality: 0.8,
    // For the capture date. Read from the original bytes, so the returned file
    // is the same with or without it.
    exif: true,
  }).catch((err: unknown) => {
    // iCloud-only items reject with PHPhotosErrorDomain 3164 when they can't
    // be downloaded (REACT-NATIVE-3). Tell the user; only report the rest.
    if (!isICloudPickerError(err)) reportError(err, { where });
    toast.error(pickerErrorMessage(err));
    return null;
  });
  if (!result || result.canceled) return null;
  return result.assets.map(a => ({
    uri: a.uri,
    mediaType: a.type === 'video' ? ('video' as const) : ('photo' as const),
    // Real picker mimeType, when present — lets uploadQueue derive a
    // coherent storage-key extension/Content-Type.
    mimeType: a.mimeType ?? undefined,
    // Video length when known, so Preview can length-gate.
    durationMs: a.type === 'video' ? assetDurationMs(a) : undefined,
    // Only the date leaves here: the EXIF can hold GPS. The picker gives no date
    // for a video.
    takenAt: a.type === 'video' ? undefined : takenAtFromExif(a.exif) ?? undefined,
  }));
}
