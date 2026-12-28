import React, { useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import PressableScale from '../PressableScale';
import LoadingBrand from '../LoadingBrand';
import { useTheme } from '../../context/ThemeContext';
import { sessionStore } from '../../lib/sessionStore';
import { haptics } from '../../lib/haptics';
import type { CategoryUI } from '../../lib/awardsData';
import type { CapsuleAwards } from '../../hooks/useCapsuleAwards';
import { Check, ImageIcon, Play, Users } from './CapsuleIcons';
import { Avatar, Divider, Empty, thumbSource, styles as shared } from './AwardsParts';
import MainButton from '../MainButton';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';
import type { AwardsMember, AwardsPhoto } from './AwardsSheet';

const GAP = 3;

const Gap = () => <View style={{ height: GAP }} />;

/** D2 (photo or video) and D3 (person). Mounted afresh for each push. */
export default function AwardsVote({ category, awards, members, photos, onDone }: {
  category: CategoryUI; awards: CapsuleAwards; members: AwardsMember[]; photos: AwardsPhoto[]; onDone: () => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const { width } = useWindowDimensions();
  const userId = sessionStore.get()?.user.id;
  const isPerson = category.target_type === 'person';
  // Frozen at push, so the buttons don't change under the slide back after saving.
  const [current] = useState(() => (isPerson ? category.my_vote?.target_user_id : category.my_vote?.target_media_id) ?? null);
  const [hadVote] = useState(() => !!category.my_vote);

  const [picked, setPicked] = useState<string | null>(current);
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState('');

  const tile = (width - GAP * 2) / 3;
  const pick = (id: string) => { haptics.selection(); setPicked(id); };

  async function run(kind: 'save' | 'remove') {
    setBusy(kind);
    setError('');
    const message = kind === 'save'
      ? await awards.saveVote(category, {
          target_user_id: isPerson ? picked : null,
          target_media_id: isPerson ? null : picked,
        })
      : await awards.removeVote(category);
    setBusy(null);
    if (message) setError(message);
    else onDone();
  }

  const eligible = members.filter(m => m.id !== userId);

  return (
    <View style={styles.page}>
      {isPerson ? (
        eligible.length === 0 ? (
          <View style={styles.page}><Empty lead={<Users size={32} color="#888888" />} title="No one to vote for yet." /></View>
        ) : (
          <ScrollView style={styles.page} contentContainerStyle={styles.inset}>
            {eligible.map((m, i) => (
              <View key={m.id}>
                {i > 0 && <Divider />}
                <PressableScale
                  style={[shared.row, styles.person]}
                  onPress={() => pick(m.id)}
                  haptic={false}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: picked === m.id }}
                  accessibilityLabel={m.name}
                >
                  <Avatar member={m} size={44} fontSize={18} />
                  <Text style={[shared.title, styles.name]} numberOfLines={1} maxFontSizeMultiplier={1.3}>{m.name}</Text>
                  {picked === m.id ? (
                    <View style={[styles.radio, { backgroundColor: accentColor }]}><Check size={16} color={onAccentColor} /></View>
                  ) : (
                    <View style={[styles.radio, styles.radioOff]} />
                  )}
                </PressableScale>
              </View>
            ))}
          </ScrollView>
        )
      ) : photos.length === 0 ? (
        <View style={styles.page}><Empty lead={<ImageIcon size={32} color="#888888" />} title="No memories to vote on yet" /></View>
      ) : (
        <FlatList
          data={photos}
          extraData={picked}
          numColumns={3}
          style={styles.page}
          keyExtractor={p => p.id}
          columnWrapperStyle={{ gap: GAP }}
          ItemSeparatorComponent={Gap}
          initialNumToRender={6}
          windowSize={5}
          getItemLayout={(_, row) => ({ length: tile, offset: (tile + GAP) * row, index: row })}
          renderItem={({ item, index }) => {
            const selected = item.id === picked;
            const source = thumbSource(item);
            return (
              <PressableScale
                style={[styles.tile, { width: tile, height: tile }]}
                onPress={() => pick(item.id)}
                haptic={false}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${item.isVideo ? 'Video' : 'Photo'} ${index + 1} of ${photos.length}`}
              >
                {source ? <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={item.id} /> : null}
                {item.isVideo && <View style={styles.video}><Play size={13} /></View>}
                {selected && (
                  <>
                    <View style={[StyleSheet.absoluteFill, styles.ring, { borderColor: accentColor }]} />
                    <View style={[styles.radio, styles.tileCheck, { backgroundColor: accentColor }]}>
                      <Check size={16} color={onAccentColor} />
                    </View>
                  </>
                )}
              </PressableScale>
            );
          }}
        />
      )}

      <View style={[styles.inset, styles.footer]}>
        {error ? <Text style={shared.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>{error}</Text> : null}
        <MainButton
          label={hadVote ? 'Update vote' : 'Cast vote'}
          onPress={() => run('save')}
          disabled={!picked || picked === current || busy !== null}
          loading={busy === 'save'}
        />
        {hadVote && (
          <PressableScale
            onPress={() => run('remove')}
            disabled={busy !== null}
            hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Remove my vote"
            style={styles.removeBtn}
          >
            {busy === 'remove'
              ? <LoadingBrand size="small" color="#FF3B30" />
              : <Text style={styles.remove} maxFontSizeMultiplier={1.3}>Remove my vote</Text>}
          </PressableScale>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  inset: { paddingHorizontal: 16 },
  person: { paddingVertical: 11 },
  name: { flex: 1 },
  radio: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  radioOff: { borderWidth: 1.5, borderColor: '#555555' },
  tile: { overflow: 'hidden', backgroundColor: '#2A2A2A' },
  ring: { borderWidth: 4 },
  tileCheck: { position: 'absolute', right: 8, bottom: 8 },
  video: {
    position: 'absolute', left: 8, top: 8, width: 26, height: 26, borderRadius: 13,
    backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center',
  },
  footer: { paddingTop: 16, gap: 16 },
  removeBtn: { alignItems: 'center' },
  remove: { color: '#FF3B30', fontSize: 15, fontWeight: '600' },
});
