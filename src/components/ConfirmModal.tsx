import React, { useEffect, useRef } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import Sheet from './capsule/Sheet';
import MainButton from './MainButton';
import { MAX_FONT_SCALE, TEXT_GREY } from '../lib/uiTokens';

interface ConfirmModalProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Cross-platform confirmation sheet. Use instead of Alert.alert — Alert does
 * not render on React Native Web, so web confirmations silently no-op.
 */
export default function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  // Callers often clear their state on close; keep the words while it slides away.
  const current = { title, message, confirmLabel, cancelLabel, destructive };
  const last = useRef(current);
  if (visible) last.current = current;
  const shown = last.current;

  // The keyboard would cover the buttons. Once isn't enough: a swipe back that
  // is stopped to ask gives the field its focus again when it settles.
  useEffect(() => {
    if (!visible) return;
    Keyboard.dismiss();
    const back = Keyboard.addListener('keyboardDidShow', () => Keyboard.dismiss());
    const settled = setTimeout(() => Keyboard.dismiss(), 500);
    return () => { back.remove(); clearTimeout(settled); };
  }, [visible]);

  return (
    <Sheet visible={visible} onClose={onCancel} locked={loading} title={shown.title}>
      <Text style={styles.message} maxFontSizeMultiplier={MAX_FONT_SCALE}>{shown.message}</Text>
      <View style={styles.actions}>
        <MainButton
          label={shown.confirmLabel}
          tone={shown.destructive ? 'destructive' : 'primary'}
          loading={loading}
          onPress={onConfirm}
        />
        <MainButton label={shown.cancelLabel} tone="secondary" disabled={loading} onPress={onCancel} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  message: { fontSize: 15, color: TEXT_GREY, lineHeight: 21 },
  actions: { gap: 10 },
});
