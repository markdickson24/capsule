// The share extension leaves a copy of each shared file in the App Group, which
// nothing else ever clears.
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

/** Call only once the file is safely stored elsewhere, or the user discarded it. */
export function deleteSharedCopies(uris: (string | undefined)[]): void {
  if (Platform.OS === 'web') return;
  for (const uri of new Set(uris)) {
    // Anything else (camera temp files, the photo library) is not ours to delete.
    if (!uri?.includes('/Containers/Shared/AppGroup/')) continue;
    FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}
