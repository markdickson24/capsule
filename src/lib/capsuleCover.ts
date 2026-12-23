// The owner-picked cover photo (capsules.cover_key). Storage RLS lets joined
// members read only the CURRENT cover_key; the owner reads every cover in the
// folder, which is what lets a replaced one be deleted.
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import { supabase, getFreshAccessToken } from './supabase';
import { sessionStore } from './sessionStore';
import { blockStore } from './blocks';
import { cache } from './cache';
import { randomUUID } from './uuid';
import { reportError } from './sentry';
import { isICloudPickerError, pickerErrorMessage } from './mediaErrors';

const BUCKET = 'capsule-media';
const MAX_EDGE = 1600;
const SIGN_SECONDS = 3600;
/** Re-sign ten minutes before the URL dies. */
const REUSE_MS = 50 * 60 * 1000;
const SAVE_FAILED = "Couldn't save the cover — try again.";

export type SignedCover = { url: string; cacheKey: string };

// cache.clear() runs on sign-out; the user id also keeps a late write apart.
const signedKey = (key: string) => `cover:${sessionStore.get()?.user.id ?? ''}:${key}`;

/** Best effort: a leftover blob is not worth failing the user's action for. */
async function removeBlob(key: string, where: string): Promise<void> {
  try {
    const { data, error } = await supabase.storage.from(BUCKET).remove([key]);
    if (error) throw error;
    // Storage answers success with nothing removed when RLS hides the object.
    if (!data?.length) throw new Error('Cover blob not removed');
  } catch (err) {
    reportError(err, { where });
  }
}

/** A zero-row update (not the owner, capsule gone) is a failure too. */
async function setCoverKey(capsuleId: string, key: string | null): Promise<void> {
  const { error, count } = await supabase
    .from('capsules')
    .update({ cover_key: key }, { count: 'exact' })
    .eq('id', capsuleId);
  if (error) throw error;
  if (count === 0) throw new Error('Capsule cover update matched no rows');
}

async function upload(key: string, uri: string): Promise<void> {
  if (Platform.OS === 'web') {
    const body = await (await fetch(uri)).arrayBuffer();
    const { error } = await supabase.storage.from(BUCKET).upload(key, body, { contentType: 'image/jpeg' });
    if (error) throw error;
    return;
  }
  const accessToken = await getFreshAccessToken();
  const result = await FileSystem.uploadAsync(
    `${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/${BUCKET}/${key}`,
    uri,
    {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!,
        'Content-Type': 'image/jpeg',
      },
    },
  );
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Storage ${result.status}: ${(result.body ?? '').slice(0, 300)}`);
  }
}

/**
 * Pick and resize; returns a local JPEG, or null when the picker is cancelled.
 * Throws an Error whose message is ready to toast. Don't call it while a Modal
 * is closing: the picker needs the screen.
 */
export async function pickCover(): Promise<string | null> {
  let picked: ImagePicker.ImagePickerResult;
  try {
    picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  } catch (err) {
    if (!isICloudPickerError(err)) reportError(err, { where: 'capsuleCover.pick' });
    throw new Error(pickerErrorMessage(err));
  }
  if (picked.canceled) return null;

  try {
    const { uri, width, height } = picked.assets[0];
    const resize = Math.max(width, height) <= MAX_EDGE ? null
      : width >= height ? { width: MAX_EDGE } : { height: MAX_EDGE };
    // Always re-encoded: the library hands over HEIC and PNG too.
    const out = await ImageManipulator.manipulateAsync(
      uri, resize ? [{ resize }] : [], { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG },
    );
    return out.uri;
  } catch (err) {
    reportError(err, { where: 'capsuleCover.upload' });
    throw new Error(SAVE_FAILED);
  }
}

/** Uploads a picked cover and makes it the capsule's. Throws like pickCover. */
export async function uploadCover(
  capsuleId: string,
  localUri: string,
  previousKey: string | null,
): Promise<{ key: string; localUri: string }> {
  const key = `${capsuleId}/cover/${randomUUID()}.jpg`;
  try {
    await upload(key, localUri);
  } catch (err) {
    reportError(err, { where: 'capsuleCover.upload' });
    throw new Error(SAVE_FAILED);
  }

  try {
    await setCoverKey(capsuleId, key);
  } catch (err) {
    reportError(err, { where: 'capsuleCover.save' });
    await removeBlob(key, 'capsuleCover.discard');
    throw new Error(SAVE_FAILED);
  }

  cache.invalidate('capsules', `capsule:${capsuleId}`);
  if (previousKey) {
    cache.invalidate(signedKey(previousKey));
    await removeBlob(previousKey, 'capsuleCover.removePrevious');
  }
  return { key, localUri };
}

/** pickCover, then uploadCover. Null when the picker is cancelled. */
export async function pickAndUploadCover(
  capsuleId: string,
  previousKey: string | null,
): Promise<{ key: string; localUri: string } | null> {
  const localUri = await pickCover();
  return localUri ? uploadCover(capsuleId, localUri, previousKey) : null;
}

export async function removeCover(capsuleId: string, key: string): Promise<void> {
  try {
    await setCoverKey(capsuleId, null);
  } catch (err) {
    reportError(err, { where: 'capsuleCover.clear' });
    throw new Error("Couldn't remove the cover — try again.");
  }
  cache.invalidate(signedKey(key), 'capsules', `capsule:${capsuleId}`);
  await removeBlob(key, 'capsuleCover.remove');
}

/** Keys that couldn't be signed are absent from the map. */
export async function signCovers(keys: string[]): Promise<Map<string, SignedCover>> {
  const out = new Map<string, SignedCover>();
  const missing: string[] = [];
  for (const key of new Set(keys)) {
    const url = cache.get<string>(signedKey(key), REUSE_MS);
    if (url) out.set(key, { url, cacheKey: key });
    else missing.push(key);
  }
  if (missing.length === 0) return out;

  // Named before the request, so a sign-out mid-flight can't file it under the next user.
  const names = missing.map(signedKey);
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(missing, SIGN_SECONDS);
  if (error) reportError(error, { where: 'capsuleCover.sign' });
  missing.forEach((key, i) => {
    const url = data?.[i]?.signedUrl;
    if (!url) return;
    cache.set(names[i], url);
    out.set(key, { url, cacheKey: key });
  });
  return out;
}

export async function signCover(key: string): Promise<SignedCover | null> {
  return (await signCovers([key])).get(key) ?? null;
}

/**
 * Newest visible picture per opened capsule. null = the fetch failed. Photos
 * from before thumbnails existed fall back to the original (~0.5 MB, disk-cached
 * by storage key); a video without a thumbnail has nothing to show.
 */
export async function fetchPhotoCovers(ids: string[]): Promise<Record<string, SignedCover> | null> {
  const { data, error } = await supabase
    .from('capsules')
    .select('id, media!media_capsule_id_fkey(uploader_id, media_type, storage_key, thumbnail_key, uploaded_at)')
    .in('id', ids)
    // Privacy: media is only ever requested for unlocked capsules.
    .eq('status', 'unlocked')
    .or('thumbnail_key.not.is.null,media_type.eq.photo', { referencedTable: 'media' })
    .order('uploaded_at', { referencedTable: 'media', ascending: false })
    .limit(5, { referencedTable: 'media' });
  if (error || !data) {
    if (error) reportError(error, { where: 'capsuleCover.photos' });
    return null;
  }

  const picks: { id: string; key: string }[] = [];
  for (const capsule of data as any[]) {
    const item = (capsule.media ?? []).find((m: any) => !blockStore.has(m.uploader_id));
    if (item) picks.push({ id: capsule.id, key: item.thumbnail_key ?? item.storage_key });
  }
  if (picks.length === 0) return {};

  const { data: signed, error: signError } = await supabase.storage
    .from('capsule-media')
    .createSignedUrls(picks.map(p => p.key), 3600);
  if (signError || !signed) {
    if (signError) reportError(signError, { where: 'capsuleCover.photosSign' });
    return null;
  }

  const covers: Record<string, SignedCover> = {};
  picks.forEach((p, i) => {
    const url = signed[i]?.signedUrl;
    if (url) covers[p.id] = { url, cacheKey: p.key };
  });
  return covers;
}
