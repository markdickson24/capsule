import { Platform } from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import { supabase, getFreshSession } from './supabase';
import { sessionStore } from './sessionStore';

export async function uploadAvatar(uri: string): Promise<string> {
  // The avatars RLS check is `auth.uid()::text = foldername[1]`, so the path's
  // user id MUST be the authenticated user — never a cached profile.id, which
  // can lag behind the live session and trigger a 403 RLS violation.
  let path: string;

  if (Platform.OS === 'web') {
    const session = sessionStore.get();
    if (!session) throw new Error('Not signed in');
    path = `${session.user.id}/avatar.jpg`;
    const resp = await fetch(uri);
    const buf = await resp.arrayBuffer();
    const { error } = await supabase.storage
      .from('avatars')
      .upload(path, buf, { contentType: 'image/jpeg', upsert: true });
    if (error) {
      console.warn('Avatar upload failed:', error.message);
      throw new Error('Check your connection and try again.');
    }
  } else {
    const { accessToken, userId } = await getFreshSession();
    path = `${userId}/avatar.jpg`;
    const resized = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 400 } }],
      { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG }
    );
    const result = await FileSystem.uploadAsync(
      `${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/avatars/${path}`,
      resized.uri,
      {
        httpMethod: 'POST',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          apikey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!,
          'Content-Type': 'image/jpeg',
          'x-upsert': 'true',
        },
      }
    );
    if (result.status < 200 || result.status >= 300) {
      throw new Error('Check your connection and try again.');
    }
  }

  const { data } = supabase.storage.from('avatars').getPublicUrl(path);
  return `${data.publicUrl}?t=${Date.now()}`;
}
