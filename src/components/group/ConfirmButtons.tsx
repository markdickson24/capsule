import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import PressableScale from '../PressableScale';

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
      <PressableScale
        style={[styles.button, styles.destructive]}
        onPress={onConfirm}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy, disabled: busy }}
      >
        {busy
          ? <ActivityIndicator color="#FFFFFF" />
          : <Text style={styles.text} maxFontSizeMultiplier={1.3}>{label}</Text>}
      </PressableScale>
      <PressableScale
        style={[styles.button, styles.cancel]}
        onPress={onCancel}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel="Cancel"
      >
        <Text style={styles.text} maxFontSizeMultiplier={1.3}>Cancel</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  message: { fontSize: 13, fontWeight: '500', color: '#888888' },
  button: { height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  destructive: { backgroundColor: '#FF3B30' },
  cancel: { backgroundColor: '#242424', borderWidth: 1, borderColor: '#2A2A2A' },
  text: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
});
