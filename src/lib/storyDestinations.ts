import Constants from 'expo-constants';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import {
  canMessage,
  canOpen,
  composeMessage,
  shareToInstagram,
  shareToSnapchat,
} from '../../modules/expo-story-share';
import { reportError } from './sentry';

export type StoryFile = { uri: string; kind: 'card' | 'sticker' };
export type StoryDestination = 'snapchat' | 'instagram' | 'messages' | 'save' | 'more';
export type StoryResult = 'opened' | 'sheet' | 'saved' | 'denied';

// Only the image ever leaves the app: no text, link or name goes with it.
async function openSheet({ uri, kind }: StoryFile): Promise<StoryResult> {
  await Sharing.shareAsync(uri, kind === 'sticker'
    ? { mimeType: 'image/png', UTI: 'public.png' }
    : { mimeType: 'image/jpeg', UTI: 'public.jpeg' });
  return 'sheet';
}

/** Opens the story composer directly. False when there's no ID or no app. */
async function openStory(to: 'snapchat' | 'instagram', { uri, kind }: StoryFile): Promise<boolean> {
  const ids = Constants.expoConfig?.extra?.storyShare;
  const id: string = (to === 'instagram' ? ids?.facebookAppId : ids?.snapClientId)?.trim() ?? '';
  if (!id || !(await canOpen(to))) return false;
  return to === 'instagram'
    ? shareToInstagram(uri, kind, id)
    : shareToSnapchat(uri, kind, id, Constants.expoConfig?.name ?? 'Capsule');
}

export async function sendStory(to: StoryDestination, file: StoryFile): Promise<StoryResult> {
  switch (to) {
    case 'snapchat':
    case 'instagram':
      try {
        if (await openStory(to, file)) return 'opened';
      } catch (err) {
        reportError(err, { where: 'sendStory', extra: { to, kind: file.kind } });
      }
      return openSheet(file);
    case 'messages': {
      if (!(await canMessage())) return openSheet(file);
      // 'cancelled' is the user's choice, not an error.
      if ((await composeMessage(file.uri)) === 'failed') throw new Error("Couldn't send the message");
      return 'opened';
    }
    case 'save': {
      // writeOnly: we only ever add to the library.
      const { status } = await MediaLibrary.requestPermissionsAsync(true);
      if (status !== 'granted') return 'denied';
      await MediaLibrary.saveToLibraryAsync(file.uri);
      return 'saved';
    }
    case 'more':
      return openSheet(file);
  }
}
