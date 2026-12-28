import AsyncStorage from '@react-native-async-storage/async-storage';
import { reportError } from './sentry';
import { NEW_RELIVE, parseRelive, type ReliveState } from './relive';

// Where someone got to in Relive it, kept on the device. The key carries the
// user id, so a second account on the same phone starts fresh.

const keyFor = (userId: string, capsuleId: string) => `cap_relive:${userId}:${capsuleId}`;

export async function readRelive(userId: string, capsuleId: string): Promise<ReliveState> {
  try {
    return parseRelive(await AsyncStorage.getItem(keyFor(userId, capsuleId)));
  } catch (err) {
    reportError(err, { where: 'reliveStore.readRelive' });
    return NEW_RELIVE;
  }
}

export function writeRelive(userId: string, capsuleId: string, state: ReliveState): void {
  AsyncStorage.setItem(keyFor(userId, capsuleId), JSON.stringify(state))
    .catch(err => reportError(err, { where: 'reliveStore.writeRelive' }));
}
