import AsyncStorage from '@react-native-async-storage/async-storage';
import { destinationCache } from '../destinationCache';
import type { Destination } from '../previewDestination';

const lake = { id: 'lake', title: 'Lake Weekend' } as Destination;

beforeEach(() => AsyncStorage.clear());

test('each user gets only their own list', async () => {
  await destinationCache.save('u1', [lake]);
  expect(await destinationCache.load('u1')).toEqual([lake]);
  expect(await destinationCache.load('u2')).toBeNull();
});

test('a corrupt entry reads as nothing', async () => {
  for (const bad of ['{not json', '{"a":1}', '[null]']) {
    await AsyncStorage.setItem('destinations:v1:u1', bad);
    expect(await destinationCache.load('u1')).toBeNull();
  }
});

test('clear removes every user’s list and nothing else', async () => {
  await destinationCache.save('u1', [lake]);
  await destinationCache.save('u2', [lake]);
  await AsyncStorage.setItem('other', '1');
  await destinationCache.clear();
  expect(await AsyncStorage.getAllKeys()).toEqual(['other']);
});
