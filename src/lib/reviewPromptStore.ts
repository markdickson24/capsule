import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';
import { reportError } from './sentry';
import { decideReviewPrompt, markViewed, parseReviewState, type ReviewPromptState } from './reviewPrompt';

// Persistence + native side of the post-unlock rating prompt. The decision
// itself is the pure decideReviewPrompt() in reviewPrompt.ts. State lives in
// AsyncStorage under a per-user key, so a second account on the same device
// starts with its own baseline; nothing is held in module state except the
// write chain below. Everything is a no-op on web.

const keyFor = (userId: string) => `cap_review_prompt:${userId}`;

// Serialize read-modify-write so a detail-screen markViewed can't race Home's
// evaluation and drop an update.
let chain: Promise<unknown> = Promise.resolve();
function update<T>(userId: string, fn: (s: ReviewPromptState) => { next: ReviewPromptState; result: T }): Promise<T | null> {
  const run = chain.then(async () => {
    const key = keyFor(userId);
    const prev = parseReviewState(await AsyncStorage.getItem(key));
    const { next, result } = fn(prev);
    if (next !== prev) await AsyncStorage.setItem(key, JSON.stringify(next));
    return result;
  }).catch((err) => {
    reportError(err, { where: 'reviewPromptStore.update' });
    return null;
  });
  chain = run;
  return run;
}

/** CapsuleDetail calls this whenever it is showing an unlocked capsule. */
export function recordUnlockedView(userId: string, capsuleId: string): void {
  if (Platform.OS === 'web') return;
  void update(userId, s => ({ next: markViewed(s, capsuleId), result: null }));
}

/**
 * Home calls this on focus. Returns true when the "Enjoying Capsule?"
 * pre-prompt should show; the ask is recorded (cooldown starts) as soon as
 * this returns true.
 */
export async function evaluateReviewPrompt(userId: string, unlockedIds: string[], blocked: boolean): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const r = await update(userId, state => {
    const d = decideReviewPrompt({ state, unlockedIds, now: Date.now(), blocked });
    return { next: d.next, result: d.prompt };
  });
  return r === true;
}

/** Open the native App Store rating sheet (iOS throttles it to 3 a year). */
export async function requestNativeReview(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (await StoreReview.hasAction()) await StoreReview.requestReview();
  } catch (err) {
    reportError(err, { where: 'reviewPromptStore.requestNativeReview' });
  }
}
