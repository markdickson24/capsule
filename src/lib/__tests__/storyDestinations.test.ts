import { sendStory, type StoryFile } from '../storyDestinations';
import { reportError } from '../sentry';
import * as Native from '../../../modules/expo-story-share';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';

const mockExtra = { storyShare: { facebookAppId: '', snapClientId: '' } };

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { get expoConfig() { return { name: 'Capsule', extra: mockExtra }; } },
}));
jest.mock('../../../modules/expo-story-share', () => ({
  canOpen: jest.fn(),
  shareToInstagram: jest.fn(),
  shareToSnapchat: jest.fn(),
  canMessage: jest.fn(),
  composeMessage: jest.fn(),
}));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('expo-media-library', () => ({ requestPermissionsAsync: jest.fn(), saveToLibraryAsync: jest.fn() }));
jest.mock('../sentry', () => ({ reportError: jest.fn() }));

const native = jest.mocked(Native);
const card: StoryFile = { uri: 'file:///card.jpg', kind: 'card' };
const sticker: StoryFile = { uri: 'file:///sticker.png', kind: 'sticker' };
const CARD_TYPE = { mimeType: 'image/jpeg', UTI: 'public.jpeg' };

beforeEach(() => {
  jest.clearAllMocks();
  mockExtra.storyShare = { facebookAppId: '', snapClientId: '' };
  native.canOpen.mockResolvedValue(true);
  native.shareToInstagram.mockResolvedValue(true);
  native.shareToSnapchat.mockResolvedValue(true);
});

test('no ID: the share sheet, and nothing native', async () => {
  mockExtra.storyShare = { facebookAppId: '  ', snapClientId: '' };
  expect(await sendStory('instagram', card)).toBe('sheet');
  expect(await sendStory('snapchat', sticker)).toBe('sheet');
  expect(native.canOpen).not.toHaveBeenCalled();
  expect(native.shareToInstagram).not.toHaveBeenCalled();
  expect(native.shareToSnapchat).not.toHaveBeenCalled();
  expect(Sharing.shareAsync).toHaveBeenNthCalledWith(1, card.uri, CARD_TYPE);
  expect(Sharing.shareAsync).toHaveBeenNthCalledWith(2, sticker.uri, { mimeType: 'image/png', UTI: 'public.png' });
});

test('an ID but the app is not installed: the share sheet', async () => {
  mockExtra.storyShare = { facebookAppId: '123', snapClientId: 'abc' };
  native.canOpen.mockResolvedValue(false);
  expect(await sendStory('instagram', card)).toBe('sheet');
  expect(native.shareToInstagram).not.toHaveBeenCalled();
});

test('an ID and the app: straight to the story', async () => {
  mockExtra.storyShare = { facebookAppId: ' 123 ', snapClientId: 'abc' };
  expect(await sendStory('instagram', card)).toBe('opened');
  expect(native.shareToInstagram).toHaveBeenCalledWith(card.uri, 'card', '123');
  expect(await sendStory('snapchat', sticker)).toBe('opened');
  expect(native.shareToSnapchat).toHaveBeenCalledWith(sticker.uri, 'sticker', 'abc', 'Capsule');
  expect(Sharing.shareAsync).not.toHaveBeenCalled();
});

test('a direct share that throws is reported and falls back', async () => {
  mockExtra.storyShare = { facebookAppId: '123', snapClientId: 'abc' };
  native.shareToSnapchat.mockRejectedValue(new Error('unreadable'));
  expect(await sendStory('snapchat', card)).toBe('sheet');
  expect(reportError).toHaveBeenCalled();
  expect(Sharing.shareAsync).toHaveBeenCalledWith(card.uri, CARD_TYPE);
});

test('save without Photos access is denied, with it the file is saved', async () => {
  jest.mocked(MediaLibrary.requestPermissionsAsync).mockResolvedValueOnce({ status: 'denied' } as any);
  expect(await sendStory('save', card)).toBe('denied');
  expect(MediaLibrary.saveToLibraryAsync).not.toHaveBeenCalled();
  jest.mocked(MediaLibrary.requestPermissionsAsync).mockResolvedValueOnce({ status: 'granted' } as any);
  expect(await sendStory('save', card)).toBe('saved');
  expect(MediaLibrary.requestPermissionsAsync).toHaveBeenCalledWith(true);
  expect(MediaLibrary.saveToLibraryAsync).toHaveBeenCalledWith(card.uri);
});

test('a device that cannot message gets the share sheet', async () => {
  native.canMessage.mockResolvedValue(false);
  expect(await sendStory('messages', card)).toBe('sheet');
  expect(native.composeMessage).not.toHaveBeenCalled();
});

test('a cancelled message is not an error, a failed one is', async () => {
  native.canMessage.mockResolvedValue(true);
  native.composeMessage.mockResolvedValueOnce('cancelled');
  expect(await sendStory('messages', card)).toBe('opened');
  native.composeMessage.mockResolvedValueOnce('failed');
  await expect(sendStory('messages', card)).rejects.toThrow();
  expect(Sharing.shareAsync).not.toHaveBeenCalled();
});
