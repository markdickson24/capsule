import React from 'react';
import { StyleSheet, View } from 'react-native';
import Sheet from '../capsule/Sheet';
import { useAfterClose } from '../capsule/SheetAfterClose';
import MainButton from '../MainButton';

export default function DiscardSheet({ visible, subtitle, onDiscard, onClose }: {
  visible: boolean;
  subtitle: string;
  onDiscard: () => void;
  onClose: () => void;
}) {
  const { closeThen, flush } = useAfterClose(onClose);
  return (
    <Sheet visible={visible} onClose={onClose} onClosed={flush} title="Discard this?" subtitle={subtitle}>
      <View style={styles.buttons}>
        <MainButton label="Discard" tone="destructive" onPress={() => closeThen(onDiscard)} />
        <MainButton label="Keep" tone="plain" onPress={onClose} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: 12 },
});
