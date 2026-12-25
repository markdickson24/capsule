import { Platform } from 'react-native';

export type StoryApp = 'instagram' | 'snapchat';
export type StoryKind = 'card' | 'sticker';
export type MessageResult = 'sent' | 'cancelled' | 'failed';

type NativeStoryShare = {
  canOpen: (app: StoryApp) => Promise<boolean>;
  shareToInstagram: (fileUri: string, kind: StoryKind, appId: string) => Promise<boolean>;
  shareToSnapchat: (fileUri: string, kind: StoryKind, clientId: string, appName: string) => Promise<boolean>;
  canMessage: () => Promise<boolean>;
  composeMessage: (fileUri: string) => Promise<MessageResult>;
};

// Native iOS builds only: same guarded require as modules/expo-live-activity.
let nativeModule: NativeStoryShare | null = null;

if (Platform.OS === 'ios') {
  try {
    const expo = require('expo') as typeof import('expo');
    nativeModule = expo.requireNativeModule('ExpoStoryShare');
  } catch {
    nativeModule = null;
  }
}

export async function canOpen(app: StoryApp): Promise<boolean> {
  return nativeModule ? nativeModule.canOpen(app) : false;
}

export async function shareToInstagram(fileUri: string, kind: StoryKind, appId: string): Promise<boolean> {
  return nativeModule ? nativeModule.shareToInstagram(fileUri, kind, appId) : false;
}

export async function shareToSnapchat(fileUri: string, kind: StoryKind, clientId: string, appName: string): Promise<boolean> {
  return nativeModule ? nativeModule.shareToSnapchat(fileUri, kind, clientId, appName) : false;
}

export async function canMessage(): Promise<boolean> {
  return nativeModule ? nativeModule.canMessage() : false;
}

export async function composeMessage(fileUri: string): Promise<MessageResult> {
  return nativeModule ? nativeModule.composeMessage(fileUri) : 'failed';
}
