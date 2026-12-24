import { Platform } from 'react-native';

// Writes the data the home and lock screen widgets read from the App Group.
// saveWidgetCover and writeWidgetSnapshot refuse (false) unless userId is the
// owner set by beginWidgetUser.

type NativeWidgetStore = {
  isAvailable: () => boolean;
  beginUser: (userId: string) => Promise<void>;
  saveCover: (userId: string, url: string, fileName: string) => Promise<boolean>;
  writeSnapshot: (userId: string, json: string, keepCovers: string[]) => Promise<boolean>;
  clear: () => Promise<void>;
};

// Absent on web, Android, Expo Go and builds that predate the module: every
// call then does nothing.
let nativeModule: NativeWidgetStore | null = null;

if (Platform.OS === 'ios') {
  try {
    const expo = require('expo') as typeof import('expo');
    nativeModule = expo.requireNativeModule('ExpoWidgetStore');
  } catch {
    nativeModule = null;
  }
}

export function isWidgetStoreAvailable(): boolean {
  if (!nativeModule) return false;
  try {
    return nativeModule.isAvailable();
  } catch {
    return false;
  }
}

/** Wipes first if the data on disk belongs to someone else. */
export async function beginWidgetUser(userId: string): Promise<void> {
  if (!nativeModule) return;
  await nativeModule.beginUser(userId);
}

/** True when the cover file is there. */
export async function saveWidgetCover(userId: string, url: string, fileName: string): Promise<boolean> {
  if (!nativeModule) return false;
  return nativeModule.saveCover(userId, url, fileName);
}

/** Also deletes covers not in keepCovers. */
export async function writeWidgetSnapshot(
  userId: string,
  json: string,
  keepCovers: string[]
): Promise<boolean> {
  if (!nativeModule) return false;
  return nativeModule.writeSnapshot(userId, json, keepCovers);
}

export async function clearWidgetStore(): Promise<void> {
  if (!nativeModule) return;
  await nativeModule.clear();
}
