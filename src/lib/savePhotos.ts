import * as MediaLibrary from 'expo-media-library';

/** Copies local shots into the Photos library. Throws if a save fails. Native only. */
export async function saveToPhotos(uris: string[]): Promise<'saved' | 'denied'> {
  // writeOnly: we only ever add to the library.
  const { status } = await MediaLibrary.requestPermissionsAsync(true);
  if (status !== 'granted') return 'denied';
  for (const uri of uris) await MediaLibrary.saveToLibraryAsync(uri);
  return 'saved';
}
