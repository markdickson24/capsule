import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import MainButton from './MainButton';
import { MAX_FONT_SCALE, TEXT_GREY } from '../lib/uiTokens';

type Props = {
  onRetry: () => void;
  message?: string;
  compact?: boolean;
};

// Shown in place of a spinner/skeleton once a loading state has taken too
// long (see useLoadingTimeout). Renders inline within the existing screen
// layout — not a modal/popup — so no card surface or backdrop.
export default function RetryPrompt({ onRetry, message = 'Taking longer than expected', compact = false }: Props) {
  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      <Text style={[styles.message, compact && styles.messageCompact]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{message}</Text>
      <MainButton label="Try again" onPress={onRetry} style={[styles.button, compact && styles.buttonCompact]} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 14,
  },
  containerCompact: {
    flex: 0,
    paddingVertical: 16,
    paddingHorizontal: 16,
    gap: 10,
  },
  message: {
    fontSize: 15,
    lineHeight: 21,
    color: TEXT_GREY,
    textAlign: 'center',
  },
  messageCompact: {
    fontSize: 13,
    lineHeight: 18,
  },
  button: { alignSelf: 'center', paddingHorizontal: 32 },
  buttonCompact: { minHeight: 44, paddingHorizontal: 20 },
});
