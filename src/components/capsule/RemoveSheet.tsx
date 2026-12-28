import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Sheet from './Sheet';
import { useAfterClose } from './SheetAfterClose';
import { Avatar } from './AwardsParts';
import ConfirmButtons from '../group/ConfirmButtons';
import PressableScale from '../PressableScale';
import { addedLine } from '../../lib/earlyLook';
import { firstName } from '../../lib/publicProfile';
import { toast } from '../../lib/toast';
import type { MediaItem, Moderation } from './MediaViewer';

/** Take down one photo, or whoever added it. Each asks again in this same sheet. */
export default function RemoveSheet({ visible, onClose, item, currentUserId, moderation, onPhotoRemoved, onPersonRemoved }: {
  visible: boolean;
  onClose: () => void;
  item: MediaItem | null;
  currentUserId: string;
  moderation: Moderation;
  onPhotoRemoved: (item: MediaItem) => void;
  onPersonRemoved: (userId: string) => void;
}) {
  const { closeThen, flush } = useAfterClose(onClose);
  const [step, setStep] = useState<'menu' | 'photo' | 'person'>('menu');
  const [busy, setBusy] = useState(false);
  const [wasVisible, setWasVisible] = useState(visible);
  // Reset on the way in, so the contents never change while it is leaving.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setStep('menu'); setBusy(false); }
  }

  const uploaderId = item?.uploader_id ?? '';
  const person = moderation.uploader(uploaderId) ?? { id: uploaderId, name: 'Someone', avatarUrl: null };
  const name = firstName(person.name);
  const own = uploaderId === currentUserId;
  const noun = item?.mediaType === 'video' ? 'video' : 'photo';

  async function confirm() {
    if (!item) return;
    setBusy(true);
    const ofPerson = step === 'person';
    const ok = ofPerson
      ? await moderation.removePerson!(uploaderId)
      : await moderation.removePhoto(item);
    // Applied once the sheet is gone: the viewer may close along with the item.
    if (ok) closeThen(() => (ofPerson ? onPersonRemoved(uploaderId) : onPhotoRemoved(item)));
    else {
      setBusy(false);
      toast.error(ofPerson ? `Couldn’t remove ${name}. Try again.` : `Couldn’t remove the ${noun}. Try again.`);
    }
  }

  const choice = (title: string, sub: string | null, onPress: () => void) => (
    <PressableScale
      style={styles.choice}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={sub ? `${title}, ${sub}` : title}
    >
      <Text style={styles.choiceTitle} maxFontSizeMultiplier={1.3}>{title}</Text>
      {sub ? <Text style={styles.sub} maxFontSizeMultiplier={1.3}>{sub}</Text> : null}
    </PressableScale>
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onClosed={flush}
      locked={busy}
      header={(
        <View style={styles.header}>
          <Avatar member={person} size={44} fontSize={18} />
          <View style={styles.who}>
            <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.3}>{person.name}</Text>
            {item ? <Text style={styles.added} maxFontSizeMultiplier={1.3}>{addedLine(item.uploaded_at, Date.now())}</Text> : null}
          </View>
        </View>
      )}
    >
      {step === 'menu' ? (
        <View style={styles.choices}>
          {choice(`Remove ${noun}`, own ? null : 'They won’t be told', () => setStep('photo'))}
          {!own && moderation.removePerson && choice(
            `Remove ${name} from ${moderation.groupName}`,
            'Also removes their photos this week. They can’t rejoin with the poster.',
            () => setStep('person'),
          )}
        </View>
      ) : (
        <ConfirmButtons
          message={step === 'photo'
            ? `This ${noun} is deleted for everyone. This can’t be undone.`
            : `${name} is removed from ${moderation.groupName} and their photos this week are deleted. This can’t be undone.`}
          label={step === 'photo' ? `Remove ${noun}` : `Remove ${name}`}
          busy={busy}
          onConfirm={confirm}
          onCancel={() => setStep('menu')}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  who: { flex: 1, gap: 2 },
  name: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  added: { fontSize: 14, color: '#888888' },
  choices: { gap: 10 },
  choice: { backgroundColor: '#242424', borderRadius: 16, padding: 16, gap: 4 },
  choiceTitle: { fontSize: 16, fontWeight: '700', color: '#FF3B30' },
  sub: { fontSize: 13, fontWeight: '500', color: '#888888' },
});
