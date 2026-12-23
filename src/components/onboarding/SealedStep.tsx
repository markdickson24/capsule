import React from 'react';
import { Animated, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FontAwesome6 } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { DISCORD_URL } from '../../lib/communityLinks';
import { countdownParts } from '../../lib/onboardingFlow';
import { openLink } from '../../lib/openLink';
import { Lock } from '../capsule/CapsuleIcons';
import EntryButton from '../entry/EntryButton';

export default function SealedStep({ title, unlockDate, opensIn, nudge, seal, onInvite, onAddPhoto, onHome }: {
  title: string;
  unlockDate: Date;
  /** "in 21 days" */
  opensIn: string;
  nudge: string;
  /** 0 to 1 as the capsule seals. */
  seal: Animated.Value;
  onInvite: () => void;
  onAddPhoto: () => void;
  onHome: () => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const insets = useSafeAreaInsets();
  // Without the lock tiles every way on fits a small phone, as on Welcome.
  const short = useWindowDimensions().height < 740;
  const left = countdownParts(unlockDate, new Date());
  const lines = [[left.days, 'days'], [left.hrs, 'hours'], [left.min, 'minutes']] as const;

  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingTop: insets.top + (short ? 45 : 53), paddingBottom: insets.bottom + 16 }]}
      alwaysBounceVertical={false}
      showsVerticalScrollIndicator={false}
    >
      <Animated.View
        style={[styles.pill, {
          opacity: seal,
          transform: [{ scale: seal.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }],
        }]}
      >
        <Lock size={14} color="#FFFFFF" />
        <Text style={styles.pillText} maxFontSizeMultiplier={1.3}>Locked · surprise mode</Text>
      </Animated.View>
      <Text style={styles.sealed} maxFontSizeMultiplier={1.3} accessibilityRole="header">Sealed.</Text>
      <Text style={styles.sub} maxFontSizeMultiplier={1.3}>“{title}” opens {opensIn}.</Text>

      <View style={styles.lines} accessible accessibilityLabel={lines.map(([n, unit]) => `${Number(n)} ${unit}`).join(', ')}>
        {lines.map(([n, unit]) => (
          <View key={unit} style={styles.line}>
            <Text style={styles.number} maxFontSizeMultiplier={1}>{n}</Text>
            <Text style={styles.unit} maxFontSizeMultiplier={1.3}>{unit}</Text>
          </View>
        ))}
      </View>

      {!short && (
        <View style={styles.slots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {[0, 1, 2, 3].map(i => <View key={i} style={styles.slot}><Lock size={18} color="#FFFFFF" /></View>)}
        </View>
      )}
      <Text style={styles.nudge}>Capsules are better full. {nudge}</Text>

      <EntryButton label="Invite people" color={accentColor} textColor={onAccentColor} onPress={onInvite} style={styles.invite} />
      <EntryButton label="Add the first photo" variant="dark" height={52} onPress={onAddPhoto} style={styles.photo} />
      <TouchableOpacity
        style={styles.discord}
        onPress={() => openLink(DISCORD_URL)}
        accessibilityRole="button"
        accessibilityLabel="Join the Capsule Discord community"
      >
        <FontAwesome6 name="discord" brand size={16} color="#FFFFFF" style={styles.logo} />
        <Text style={styles.link} maxFontSizeMultiplier={1.3}>Join our Discord community</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.home} onPress={onHome} hitSlop={10} accessibilityRole="button">
        <Text style={styles.link} maxFontSizeMultiplier={1.3}>Take me home</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16 },
  pill: {
    alignSelf: 'flex-start', height: 30, flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, borderRadius: 100, backgroundColor: 'rgba(0,0,0,0.35)',
  },
  pillText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  sealed: { marginTop: 12, fontSize: 44, fontWeight: '900', letterSpacing: -0.88, color: '#FFFFFF' },
  sub: { marginTop: 5, fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  lines: { marginTop: 9 },
  line: { height: 62, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  number: { fontSize: 58, fontWeight: '900', letterSpacing: -1.16, fontVariant: ['tabular-nums'], color: '#FFFFFF' },
  unit: { fontSize: 18, fontWeight: '600', color: '#FFFFFF' },
  slots: { marginTop: 18, flexDirection: 'row', gap: 6 },
  slot: { flex: 1, height: 64, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  nudge: { marginTop: 18, fontSize: 15, fontWeight: '500', color: '#FFFFFF' },
  invite: { marginTop: 22 },
  photo: { marginTop: 12, backgroundColor: '#1A1A1A' },
  discord: { marginTop: 12, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  logo: { width: 20, textAlign: 'center' },
  link: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  home: { marginTop: 16, alignSelf: 'center' },
});
