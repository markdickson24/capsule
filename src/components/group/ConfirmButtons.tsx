import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MainButton from '../MainButton';

/** The question inside a sheet: one line, the destructive button and Cancel. */
export default function ConfirmButtons({ message, label, busy = false, onConfirm, onCancel }: {
  message: string;
  label: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.message} maxFontSizeMultiplier={1.3}>{message}</Text>
      <MainButton label={label} tone="destructive" loading={busy} onPress={onConfirm} />
      <MainButton label="Cancel" tone="secondary" disabled={busy} onPress={onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  message: { fontSize: 13, fontWeight: '500', color: '#888888' },
});
