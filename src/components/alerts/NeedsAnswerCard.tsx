import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import MainButton from '../MainButton';
import { hitSlopFor, MAX_FONT_SCALE } from '../../lib/uiTokens';
import { Close } from '../capsule/CapsuleIcons';

/** A pending invite or friend request: who or what, and yes or no. */
export default function NeedsAnswerCard({
  picture, title, subtitle, onOpen, onAccept, onDecline, acceptLabel, declineLabel,
}: {
  picture: React.ReactNode;
  title: string;
  subtitle: string;
  onOpen?: () => void;
  onAccept: () => void;
  onDecline: () => void;
  acceptLabel: string;
  declineLabel: string;
}) {
  return (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.main}
        activeOpacity={0.7}
        onPress={onOpen}
        disabled={!onOpen}
        accessibilityRole={onOpen ? 'button' : undefined}
      >
        {picture}
        <View style={styles.text}>
          <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>{title}</Text>
          <Text style={styles.sub} numberOfLines={1} maxFontSizeMultiplier={1.3}>{subtitle}</Text>
        </View>
      </TouchableOpacity>
      <View style={styles.actions}>
        <MainButton
          label="Accept"
          style={styles.accept}
          onPress={onAccept}
          accessibilityLabel={acceptLabel}
        />
        <TouchableOpacity
          style={styles.decline}
          onPress={onDecline}
          hitSlop={hitSlopFor(36)}
          accessibilityRole="button"
          accessibilityLabel={declineLabel}
        >
          <Close size={16} color="#888888" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    marginHorizontal: 16, marginVertical: 4, minHeight: 72, padding: 12,
    borderRadius: 16, backgroundColor: '#1A1A1A',
  },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 16, fontWeight: '600', lineHeight: 21, color: '#FFFFFF' },
  sub: { fontSize: 13, fontWeight: '500', lineHeight: 17, color: '#888888' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  accept: { minHeight: 44, borderRadius: 22, paddingHorizontal: 16 },
  decline: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#242424', alignItems: 'center', justifyContent: 'center' },
});
