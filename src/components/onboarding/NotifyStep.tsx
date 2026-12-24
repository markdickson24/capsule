import React from 'react';
import { Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { MOMENT_GRADIENTS } from '../../lib/onboardingFlow';
import { Lock } from '../capsule/CapsuleIcons';
import EntryButton from '../entry/EntryButton';

/** A look at the two pushes, then the ask. */
export default function NotifyStep({ title, unlockDate, saving, onYes, onLater }: {
  title: string;
  unlockDate: Date;
  saving: boolean;
  onYes: () => void;
  onLater: () => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const day = unlockDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const date = unlockDate.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  // As on a lock screen: no AM or PM.
  const clock = unlockDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s*[AP]M/i, '');

  // The words the server sends (supabase/functions/unlock-capsules).
  const pushes = [
    { title: '🔓 Your capsule just opened!', when: 'now', body: `"${title}" is unlocked — see what's inside and vote on awards.` },
    { title: '⏳ Capsule unlocking soon', when: 'yesterday', body: `"${title}" unlocks tomorrow.` },
  ];

  return (
    <View style={styles.fill}>
      {/* Gives up its space first on a short screen. */}
      <View style={[styles.preview, { marginTop: insets.top + 50 }]}>
        <View style={styles.pill}>
          <Text style={styles.pillText} maxFontSizeMultiplier={1.3}>A peek at {day}</Text>
        </View>
        <Text style={styles.clock} maxFontSizeMultiplier={1.3}>{clock}</Text>
        <View style={styles.cards}>
          {pushes.map(p => (
            <View key={p.title} style={styles.card}>
              <LinearGradient colors={MOMENT_GRADIENTS.wedding} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.appIcon}>
                <Lock size={20} color="#FFFFFF" />
              </LinearGradient>
              <View style={styles.fill}>
                <View style={styles.cardTop}>
                  <Text style={styles.cardTitle} numberOfLines={1} maxFontSizeMultiplier={1.3}>{p.title}</Text>
                  <Text style={styles.cardWhen} maxFontSizeMultiplier={1.3}>{p.when}</Text>
                </View>
                <Text style={styles.cardBody} numberOfLines={2} maxFontSizeMultiplier={1.3}>{p.body}</Text>
              </View>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.sheet}>
        <ScrollView style={styles.scroll} alwaysBounceVertical={false} contentContainerStyle={{ paddingBottom: insets.bottom + 10 }}>
          <Text style={styles.heading} numberOfLines={3} maxFontSizeMultiplier={1.3} accessibilityRole="header">
            “{title}” opens {date}.
          </Text>
          <Text style={styles.body}>
            Want us to tell you the second it unlocks? That's the whole point of Capsule — don't miss it.
          </Text>
          <EntryButton
            label={Platform.OS === 'web' ? 'Sounds good' : 'Yes, notify me'}
            color={accentColor}
            textColor={onAccentColor}
            onPress={onYes}
            loading={saving}
            style={styles.yes}
          />
          <TouchableOpacity style={styles.later} onPress={onLater} disabled={saving} hitSlop={10} accessibilityRole="button">
            <Text style={styles.laterText} maxFontSizeMultiplier={1.3}>Maybe later</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  preview: { flex: 1, minHeight: 0, overflow: 'hidden' },
  pill: { alignSelf: 'center', height: 30, paddingHorizontal: 12, borderRadius: 100, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center' },
  pillText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  clock: { marginTop: 8, textAlign: 'center', fontSize: 84, fontWeight: '900', letterSpacing: -1.68, color: '#FFFFFF' },
  cards: { marginTop: 22, paddingHorizontal: 16, gap: 10 },
  card: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 20, backgroundColor: 'rgba(44,44,48,0.94)' },
  appIcon: { width: 38, height: 38, borderRadius: 9, borderWidth: 1, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { flex: 1, fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  cardWhen: { fontSize: 12, color: '#C8C8C8' },
  cardBody: { fontSize: 14, color: '#FFFFFF' },
  sheet: { maxHeight: '70%', paddingHorizontal: 16, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: '#1A1A1A' },
  scroll: { flexGrow: 0 },
  heading: { marginTop: 24, fontSize: 24, fontWeight: '800', letterSpacing: -0.48, color: '#FFFFFF' },
  body: { marginTop: 16, fontSize: 15, fontWeight: '500', color: '#888888' },
  yes: { marginTop: 62 },
  later: { marginTop: 22, alignSelf: 'center' },
  laterText: { fontSize: 15, fontWeight: '600', color: '#888888' },
});
