// An early look owner taking down a photo or a person. Files go first: once the
// row is gone nothing names them. If they can't be deleted the row stays.
import { supabase } from './supabase';
import { sessionStore } from './sessionStore';
import { cache } from './cache';
import { reportError } from './sentry';
import { chunk, readAllPages } from '../../supabase/functions/_shared/paging';

type Files = { storage_key: string; alt_storage_key?: string | null; thumbnail_key?: string | null };

const keysOf = (rows: Files[]) => rows.flatMap(r =>
  [r.storage_key, r.alt_storage_key, r.thumbnail_key].filter((k): k is string => !!k));

/** Throws unless every one of these files is gone. */
async function deleteFiles(keys: string[]) {
  const bucket = supabase.storage.from('capsule-media');
  for (const part of chunk(keys, 100)) {
    const { data, error } = await bucket.remove(part);
    if (error) throw error;
    if ((data?.length ?? 0) >= part.length) continue;
    // Short, and no error: either a policy blocked the delete or an earlier try
    // already did it. We can read these files, so one that still signs is still there.
    const { data: signed, error: signError } = await bucket.createSignedUrls(part, 60);
    if (signError || !signed) throw signError ?? new Error('Could not check removed files');
    if (signed.some(s => s.signedUrl)) throw new Error('Files not removed');
  }
}

export async function removeGroupPhoto(media: Files & { id: string; capsule_id: string }): Promise<boolean> {
  try {
    await deleteFiles(keysOf([media]));
    const { error } = await supabase.rpc('remove_group_photo', { p_media_id: media.id });
    if (error) throw error;
  } catch (e) {
    reportError(e, { where: 'removeGroupPhoto', extra: { capsuleId: media.capsule_id } });
    return false;
  }
  cache.invalidate(`media:${media.capsule_id}`, `signedUrls:${media.capsule_id}`);
  return true;
}

export async function removeGroupPerson(groupId: string, capsuleId: string, userId: string): Promise<boolean> {
  let capsuleIds = [capsuleId];
  try {
    // The function deletes their photos from every collecting capsule of mine
    // in this group, so the files of all of them have to go.
    const { data: collecting, error: capsulesError } = await supabase
      .from('capsules')
      .select('id')
      .eq('group_id', groupId)
      .eq('from_schedule', true)
      .eq('status', 'active')
      .eq('owner_id', sessionStore.get()?.user.id ?? '');
    if (capsulesError) throw capsulesError;
    capsuleIds = [...new Set([capsuleId, ...(collecting ?? []).map(c => c.id)])];

    const { rows, error: mediaError } = await readAllPages((from, to) => supabase
      .from('media')
      .select('storage_key, alt_storage_key, thumbnail_key')
      .in('capsule_id', capsuleIds)
      .eq('uploader_id', userId)
      .order('id')
      .range(from, to));
    if (mediaError) throw mediaError;
    await deleteFiles(keysOf(rows));

    const { error } = await supabase.rpc('remove_group_person', { p_group_id: groupId, p_user_id: userId });
    if (error) throw error;
  } catch (e) {
    reportError(e, { where: 'removeGroupPerson', extra: { capsuleId } });
    return false;
  }
  cache.invalidate(
    ...capsuleIds.flatMap(id => [`media:${id}`, `signedUrls:${id}`, `capsule:${id}`]),
    `group:${groupId}`, `group-members:${groupId}`, `group-capsules:${groupId}`,
  );
  return true;
}
