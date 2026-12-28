import React, { useEffect } from 'react';
import { AccessibilityInfo, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import PressableScale from '../PressableScale';
import { AlertCircle } from '../PeopleIcons';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';

/** A failed action or load, with a way to repeat exactly that. */
export default function InlineError({ message, onRetry, style }: {
  message: string;
  onRetry: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { accentColor } = useTheme();
  useEffect(() => { AccessibilityInfo.announceForAccessibility(message); }, [message]);
  return (
    <View style={[styles.card, style]} accessibilityLiveRegion="polite">
      <AlertCircle size={20} color="#FF3B30" />
      <Text style={styles.text} maxFontSizeMultiplier={MAX_FONT_SCALE}>{message}</Text>
      <PressableScale
        style={styles.retry}
        hitSlop={8}
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel="Try again"
      >
        <Text style={[styles.retryText, { color: accentColor }]} maxFontSizeMultiplier={1.3}>Try again</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#1A1A1A', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12,
  },
  text: { flex: 1, fontSize: 13, fontWeight: '500', color: '#FFFFFF' },
  // 28 high plus the slop makes the 44pt target without growing the card.
  retry: { minHeight: 28, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' },
  retryText: { fontSize: 13, fontWeight: '700' },
});
