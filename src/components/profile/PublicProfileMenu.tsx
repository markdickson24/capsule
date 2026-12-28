import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Sheet from '../capsule/Sheet';
import { useAfterClose } from '../capsule/SheetAfterClose';
import PressableScale from '../PressableScale';
import { Ban, Flag, UserMinus } from '../PeopleIcons';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';

/** The ••• sheet on someone's profile. */
export default function PublicProfileMenu({ visible, name, isFriend, isBlocked, onClose, onUnfriend, onReport, onBlock, onUnblock }: {
  visible: boolean;
  name: string;
  isFriend: boolean;
  isBlocked: boolean;
  onClose: () => void;
  onUnfriend: () => void;
  onReport: () => void;
  onBlock: () => void;
  onUnblock: () => void;
}) {
  // Each action waits for the sheet: Report and the block confirm are Modals too.
  const { closeThen, flush } = useAfterClose(onClose);
  const rows = [
    ...(isFriend ? [{ label: 'Unfriend', Icon: UserMinus, color: '#FFFFFF', run: onUnfriend }] : []),
    { label: 'Report', Icon: Flag, color: '#FF3B30', run: onReport },
    isBlocked
      ? { label: 'Unblock', Icon: Ban, color: '#FFFFFF', run: onUnblock }
      : { label: 'Block', Icon: Ban, color: '#FF3B30', run: onBlock },
  ];
  return (
    <Sheet visible={visible} onClose={onClose} onClosed={flush} title={name}>
      <View style={styles.body}>
        <View style={styles.card}>
          {rows.map(({ label, Icon, color, run }, i) => (
            <PressableScale
              key={label}
              style={[styles.row, i > 0 && styles.line]}
              scaleTo={0.98}
              onPress={() => closeThen(run)}
              accessibilityRole="button"
              accessibilityLabel={label}
            >
              <Icon size={22} color={color} />
              <Text style={[styles.label, { color }]} maxFontSizeMultiplier={1.3}>{label}</Text>
            </PressableScale>
          ))}
        </View>
        <Text style={styles.note} maxFontSizeMultiplier={MAX_FONT_SCALE}>They’re never told you blocked them.</Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  card: { backgroundColor: '#242424', borderRadius: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 58, paddingHorizontal: 16 },
  line: { borderTopWidth: 1, borderTopColor: '#2A2A2A' },
  label: { fontSize: 16, fontWeight: '600' },
  note: { fontSize: 13, fontWeight: '500', color: '#888888' },
});
