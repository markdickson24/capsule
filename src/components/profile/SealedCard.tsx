import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { LockIcon } from '../OutlineIcons';
import { useNow } from '../home/useNow';
import { sealedCard, SealedChoice } from '../../lib/profileTimeline';

export default function SealedCard({ choice, count, onPress }: {
  choice: SealedChoice;
  count: number | null;
  onPress: (capsuleId: string) => void;
}) {
  const { accentColor } = useTheme();
  const now = useNow(60_000, choice.kind === 'dated' ? new Date(choice.targetAt).getTime() : undefined);
  const card = sealedCard(choice, count, now);
  return (
    <TouchableOpacity
      style={styles.card}
      onPress={() => onPress(choice.id)}
      accessibilityRole="button"
      accessibilityLabel={[card.title, card.subtitle, card.countdown, card.caption].filter(Boolean).join(', ')}
    >
      <View style={[styles.tile, { backgroundColor: `${accentColor}26` }]}>
        <LockIcon size={22} color={accentColor} />
      </View>
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>{card.title}</Text>
        {card.subtitle ? <Text style={styles.subtitle}>{card.subtitle}</Text> : null}
      </View>
      {card.countdown ? (
        <View style={styles.right}>
          <Text style={[styles.countdown, { color: accentColor }]}>{card.countdown}</Text>
          {card.caption ? <Text style={styles.caption}>{card.caption}</Text> : null}
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#1A1A1A',
    borderRadius: 16, padding: 14, paddingRight: 16,
  },
  tile: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 3 },
  title: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  subtitle: { fontSize: 13, color: '#888888' },
  right: { alignItems: 'flex-end', gap: 2 },
  countdown: { fontSize: 20, fontWeight: '700' },
  caption: { fontSize: 12, color: '#888888' },
});
