import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import { Close, Lock, UserPlus } from '../capsule/CapsuleIcons';

/** Something that isn't a capsule yet. */
export function DashedCard({ title, line }: { title: string; line: string }) {
  return (
    <View style={styles.dashed}>
      <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.3}>{title}</Text>
      <Text style={styles.line} maxFontSizeMultiplier={1.3}>{line}</Text>
    </View>
  );
}

export function NudgeCard({ onAdd, onDismiss }: { onAdd: () => void; onDismiss: () => void }) {
  return (
    <View style={styles.nudge}>
      <Text style={styles.nudgeTitle} maxFontSizeMultiplier={1.3}>Add your people</Text>
      <Text style={styles.nudgeBody} maxFontSizeMultiplier={1.3}>Everyone in the group joins each new capsule automatically.</Text>
      <PressableScale style={styles.pill} onPress={onAdd} accessibilityRole="button" accessibilityLabel="Add people">
        <UserPlus size={18} color="#FFFFFF" />
        <Text style={styles.pillText} maxFontSizeMultiplier={1.3}>Add people</Text>
      </PressableScale>
      <PressableScale style={styles.dismiss} onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Dismiss add members prompt">
        <Close size={16} color="#888888" />
      </PressableScale>
    </View>
  );
}

/** The owner's Pro ended, so the schedule starts nothing. */
export function LapsedCard({ onUpgrade }: { onUpgrade: () => void }) {
  return (
    <View style={styles.nudge}>
      <Text style={styles.nudgeTitle} maxFontSizeMultiplier={1.3}>Your group has stopped</Text>
      <Text style={styles.nudgeBody} maxFontSizeMultiplier={1.3}>
        Repeating groups need Capsule Pro. Get it back and the next one starts.
      </Text>
      <PressableScale style={styles.pill} onPress={onUpgrade} accessibilityRole="button" accessibilityLabel="Get Capsule Pro">
        <Text style={styles.pillText} maxFontSizeMultiplier={1.3}>Get Capsule Pro</Text>
      </PressableScale>
    </View>
  );
}

/** Closes the list for someone who can't see the capsules from before they joined. */
export function JoinedLater({ title, line }: { title: string; line: string }) {
  return (
    <View style={styles.joined}>
      <Lock size={22} color="#888888" />
      <Text style={styles.joinedTitle} maxFontSizeMultiplier={1.3}>{title}</Text>
      <Text style={styles.joinedLine} maxFontSizeMultiplier={1.3}>{line}</Text>
    </View>
  );
}

export function LoadingCards() {
  return (
    <View style={styles.placeholders}>
      <View style={[styles.placeholder, styles.tall]} />
      <View style={styles.placeholder} />
    </View>
  );
}

export function FailedCard({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.failed}>
      <Text style={styles.title} maxFontSizeMultiplier={1.3}>Couldn’t load the capsules</Text>
      <PressableScale style={styles.pill} onPress={onRetry} accessibilityRole="button" accessibilityLabel="Try again">
        <Text style={styles.pillText} maxFontSizeMultiplier={1.3}>Try again</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  dashed: {
    minHeight: 68, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#2A2A2A',
    padding: 14, gap: 4, justifyContent: 'center',
  },
  title: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  line: { fontSize: 13, fontWeight: '500', color: '#888888' },
  nudge: { backgroundColor: '#1A1A1A', borderRadius: 18, paddingVertical: 16, paddingHorizontal: 14 },
  nudgeTitle: { fontSize: 17, fontWeight: '700', color: '#FFFFFF', paddingRight: 36 },
  nudgeBody: { marginTop: 6, fontSize: 14, fontWeight: '500', lineHeight: 20, color: '#888888' },
  pill: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12,
    height: 44, borderRadius: 22, paddingHorizontal: 16, backgroundColor: '#242424',
  },
  pillText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  dismiss: { position: 'absolute', top: 4, right: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  joined: { alignItems: 'center', gap: 6, paddingHorizontal: 32, paddingTop: 12 },
  joinedTitle: { fontSize: 14, fontWeight: '700', color: '#FFFFFF', textAlign: 'center' },
  joinedLine: { fontSize: 13, fontWeight: '500', color: '#888888', textAlign: 'center' },
  placeholders: { gap: 12 },
  placeholder: { height: 132, borderRadius: 18, backgroundColor: '#1A1A1A' },
  tall: { height: 150, borderRadius: 20 },
  failed: { alignItems: 'flex-start' },
});
