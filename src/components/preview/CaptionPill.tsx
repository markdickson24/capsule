import React from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

const HINT = 'Add a caption…';

/**
 * The caption, hugging its text. A Text underneath sizes the pill and draws the
 * hint (iOS can clip its own placeholder); the input covers all of it.
 */
export default function CaptionPill({ value, onChangeText, maxWidth }: {
  value: string;
  onChangeText: (text: string) => void;
  maxWidth: number;
}) {
  const { accentColor } = useTheme();
  return (
    <View style={[styles.pill, { maxWidth }]}>
      <Text
        style={[styles.text, value ? styles.sizer : styles.hint]}
        numberOfLines={3}
        maxFontSizeMultiplier={1.3}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {value || HINT}
      </Text>
      <TextInput
        style={[styles.text, styles.input]}
        value={value}
        onChangeText={onChangeText}
        maxLength={150}
        multiline
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
        selectionColor={accentColor}
        maxFontSizeMultiplier={1.3}
        accessibilityLabel="Caption"
        accessibilityHint={HINT}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { minWidth: 148, minHeight: 42, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center' },
  text: {
    paddingHorizontal: 18, paddingTop: 11, paddingBottom: 11,
    fontSize: 15, lineHeight: 20, fontWeight: '600', color: '#FFFFFF', textAlign: 'center',
  },
  sizer: { opacity: 0 },
  hint: { fontWeight: '500', color: 'rgba(255,255,255,0.8)' },
  input: { ...StyleSheet.absoluteFillObject },
});
