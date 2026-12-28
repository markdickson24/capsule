// The last capsule list each user loaded, so a shot can still be queued with no signal.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Destination } from './previewDestination';
import { reportError } from './sentry';

const PREFIX = 'destinations:v1:';

export const destinationCache = {
  async save(userId: string, capsules: Destination[]): Promise<void> {
    try {
      await AsyncStorage.setItem(PREFIX + userId, JSON.stringify(capsules));
    } catch (e) {
      reportError(e, { where: 'destinationCache.save' });
    }
  },
  /** Null when there is nothing usable. */
  async load(userId: string): Promise<Destination[] | null> {
    try {
      const list = JSON.parse((await AsyncStorage.getItem(PREFIX + userId)) ?? 'null');
      return Array.isArray(list) && list.every(c => typeof c?.id === 'string') ? list : null;
    } catch {
      return null;
    }
  },
  /** For sign-out: every user's list. */
  async clear(): Promise<void> {
    try {
      const keys = await AsyncStorage.getAllKeys();
      await AsyncStorage.multiRemove(keys.filter(k => k.startsWith(PREFIX)));
    } catch (e) {
      reportError(e, { where: 'destinationCache.clear' });
    }
  },
};
