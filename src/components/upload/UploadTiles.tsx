import React, { useEffect, useRef, useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { uploadQueue, UploadTask } from '../../lib/uploadQueue';
import { saveToPhotos } from '../../lib/savePhotos';
import { toast } from '../../lib/toast';
import { reportError } from '../../lib/sentry';
import LoadingBrand from '../LoadingBrand';
import PressableScale from '../PressableScale';
import Sheet from '../capsule/Sheet';
import { useAfterClose } from '../capsule/SheetAfterClose';
import MainButton from '../MainButton';
import { Close } from '../capsule/CapsuleIcons';
import { RefreshIcon, VideoIcon } from '../OutlineIcons';
import { Clock } from '../PeopleIcons';

// Why the server said no: the word on the tile and the sheet's title.
const REFUSALS = {
  full: { label: 'Capsule full', title: 'This capsule is full' },
  closed: { label: 'Closed', title: 'This capsule is closed to new photos' },
  gone: { label: 'Capsule gone', title: 'This capsule is no longer here' },
};

/**
 * The thumbnails of uploads that are still going or failed. A shot that failed
 * may exist only on this phone, so removing one asks first. Keep it mounted when
 * `tasks` empties, so an open sheet can animate away.
 */
export default function UploadTiles({ tasks }: { tasks: UploadTask[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = tasks.find(t => t.id === openId && t.status === 'failed');
  // What the sheet shows while it closes, after its task has gone.
  const shown = useRef(open);
  if (open) shown.current = open;
  // Forget a finished task, so the sheet can't come back by itself.
  useEffect(() => {
    if (openId && !open) setOpenId(null);
  }, [openId, open]);

  const latest = useRef(tasks);
  latest.current = tasks;
  const { closeThen, flush } = useAfterClose(() => setOpenId(null));
  // Acts once the sheet is gone, and only if the upload is still there and failed.
  function act(run: (id: string) => void) {
    const id = open?.id;
    if (!id) return;
    closeThen(() => {
      if (latest.current.some(t => t.id === id && t.status === 'failed')) run(id);
    });
  }

  const saving = useRef(false);
  async function save(id: string) {
    const task = latest.current.find(t => t.id === id);
    if (!task || saving.current) return;
    saving.current = true;
    try {
      const uris = [task.uri, task.altUri].filter((u): u is string => !!u);
      if (await saveToPhotos(uris) === 'saved') toast.show('Saved to Photos');
      else toast.error('Capsule can’t save to your Photos.', { label: 'Settings', onPress: () => Linking.openSettings() });
    } catch (err) {
      reportError(err, { where: 'UploadTiles.save', extra: { mediaType: task.mediaType } });
      toast.error('Couldn’t save to Photos. Try again.');
    } finally {
      saving.current = false;
    }
  }

  const sheet = shown.current;
  const noun = sheet?.mediaType === 'video' ? 'video' : 'photo';

  return (
    <>
      {tasks.length > 0 && (
        <View style={styles.pendingRow}>
          {tasks.map(t => (
            <View key={t.id} style={styles.pending}>
              {t.mediaType === 'photo' ? (
                <Image source={t.uri} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <View style={[StyleSheet.absoluteFill, styles.pendingVideo]}>
                  <VideoIcon size={20} color="#888888" />
                </View>
              )}
              {t.status === 'uploading' ? (
                <View style={styles.pendingOverlay}>
                  {t.notBefore && t.notBefore > Date.now() ? (
                    <View style={styles.retry}>
                      <Clock size={18} color="#FFFFFF" />
                      <Text style={[styles.retryText, styles.centred]} maxFontSizeMultiplier={1.3}>Waiting to start</Text>
                    </View>
                  ) : (
                    <LoadingBrand size="small" color="#FFFFFF" />
                  )}
                </View>
              ) : t.refusal ? (
                <PressableScale
                  style={[styles.pendingOverlay, styles.failedOverlay]}
                  onPress={() => setOpenId(t.id)}
                  accessibilityRole="button"
                  accessibilityLabel={REFUSALS[t.refusal].label}
                >
                  <Text style={[styles.retryText, styles.centred]} maxFontSizeMultiplier={1.3}>{REFUSALS[t.refusal].label}</Text>
                </PressableScale>
              ) : (
                <View style={[styles.pendingOverlay, styles.failedOverlay]}>
                  <PressableScale
                    style={styles.retry}
                    onPress={() => uploadQueue.retry(t.id)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Try upload again"
                  >
                    <RefreshIcon size={18} color="#FFFFFF" />
                    <Text style={styles.retryText} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>Try again</Text>
                  </PressableScale>
                  <PressableScale
                    style={styles.dismiss}
                    onPress={() => setOpenId(t.id)}
                    hitSlop={12}
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss failed upload"
                  >
                    <Close size={13} color="#FFFFFF" />
                  </PressableScale>
                </View>
              )}
            </View>
          ))}
        </View>
      )}

      <Sheet
        visible={!!open}
        onClose={() => setOpenId(null)}
        onClosed={flush}
        title={sheet?.refusal ? REFUSALS[sheet.refusal].title : `Remove this ${noun}?`}
        subtitle="It’s only on this phone. Save it to Photos to keep it."
      >
        <View style={styles.buttons}>
          {Platform.OS !== 'web' && <MainButton label="Save to Photos" onPress={() => act(save)} />}
          {sheet?.refusal && <MainButton tone="secondary" label="Try again" onPress={() => act(id => uploadQueue.retry(id))} />}
          <MainButton label="Remove" tone="destructive" onPress={() => act(id => uploadQueue.dismiss(id))} />
          <MainButton label="Keep" tone="plain" onPress={() => setOpenId(null)} />
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  pendingRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  pending: { width: 72, height: 72, borderRadius: 10, overflow: 'hidden', backgroundColor: '#1A1A1A' },
  pendingVideo: { alignItems: 'center', justifyContent: 'center' },
  pendingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center', justifyContent: 'center',
  },
  failedOverlay: { backgroundColor: 'rgba(0,0,0,0.65)', borderWidth: 1, borderColor: '#FF3B30', borderRadius: 10 },
  retry: { alignItems: 'center', gap: 2 },
  retryText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  dismiss: {
    position: 'absolute', top: 4, right: 4, width: 20, height: 20, borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center',
  },
  centred: { textAlign: 'center', paddingHorizontal: 4 },
  buttons: { gap: 12 },
});
