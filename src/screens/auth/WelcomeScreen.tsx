import React, { useEffect, useState } from 'react';
import { AppState, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AuthStackParamList } from '../../types/navigation';
import { signInWithGoogle } from '../../lib/googleAuth';
import { signInWithApple } from '../../lib/appleAuth';
import { sessionStore } from '../../lib/sessionStore';
import { SAMPLE_TITLE, sampleCountdown, sampleOpensLine } from '../../lib/entrySample';
import { useNow } from '../../components/home/useNow';
import { LockIcon } from '../../components/OutlineIcons';
import { Close } from '../../components/capsule/CapsuleIcons';
import AppleButton from '../../components/entry/AppleButton';
import EntryButton from '../../components/entry/EntryButton';
import { ENTRY_FOCUS, ENTRY_PHOTO } from '../../components/entry/entryPhoto';

type Props = {
  navigation: NativeStackNavigationProp<AuthStackParamList, 'Welcome'>;
};

/** The time, fresh on every minute and on return to the app. */
function useMinute(): Date {
  useNow(60000, 0);
  const [, setReturns] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s === 'active') setReturns(n => n + 1); });
    return () => sub.remove();
  }, []);
  return new Date();
}

export default function WelcomeScreen({ navigation }: Props) {
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const now = useMinute();

  useEffect(() => {
    sessionStore.consumeSessionExpired().then(setExpired);
  }, []);

  async function handleGoogle() {
    setGoogleLoading(true);
    setError('');
    const { error: err } = await signInWithGoogle();
    if (err) setError(err);
    setGoogleLoading(false);
  }

  async function handleApple() {
    if (appleLoading) return;
    setAppleLoading(true);
    setError('');
    const { error: err } = await signInWithApple();
    if (err) setError(err);
    setAppleLoading(false);
  }

  const countdown = sampleCountdown(now);
  const opensLine = sampleOpensLine(now);

  return (
    <View style={styles.screen}>
      <Image source={ENTRY_PHOTO} style={styles.photo} contentFit="cover" contentPosition={ENTRY_FOCUS} />
      <LinearGradient
        colors={['rgba(10,10,10,0.55)', 'rgba(10,10,10,0)', 'rgba(10,10,10,0.15)', 'rgba(10,10,10,0.88)', '#0A0A0A', '#0A0A0A']}
        locations={[0, 0.16, 0.34, 0.55, 0.7, 1]}
        style={StyleSheet.absoluteFill}
      />

      {expired ? (
        <View style={[styles.banner, { top: insets.top + 4 }]}>
          <LockIcon size={16} color="#FFB020" />
          <Text style={styles.bannerText} maxFontSizeMultiplier={1.3}>Your session expired. Please sign in again.</Text>
          <TouchableOpacity style={styles.dismiss} onPress={() => setExpired(false)} accessibilityRole="button" accessibilityLabel="Dismiss">
            <Close size={16} color="#FFD18A" />
          </TouchableOpacity>
        </View>
      ) : (
        <Text style={[styles.brand, { top: insets.top + 5 }]} maxFontSizeMultiplier={1.3}>Capsule</Text>
      )}

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}>
        <View accessible accessibilityLabel={`Example capsule: ${SAMPLE_TITLE}, ${opensLine.replace('Opens', 'opens')}`}>
          <View style={styles.pill}>
            <LockIcon size={14} color="#FFFFFF" />
            <Text style={styles.pillText} maxFontSizeMultiplier={1.3}>Locked · 14 memories inside</Text>
          </View>
          <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>{SAMPLE_TITLE}</Text>
          <View style={styles.countdown}>
            {([['days', countdown.days], ['hrs', countdown.hrs], ['min', countdown.min]] as const).map(([unit, value]) => (
              <View key={unit} style={styles.group}>
                <Text style={styles.number} maxFontSizeMultiplier={1.3}>{value}</Text>
                <Text style={styles.unit} maxFontSizeMultiplier={1.3}>{unit}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.opens} maxFontSizeMultiplier={1.3}>{opensLine}</Text>
        </View>

        {/* No room for the tiles on a short screen. */}
        {height >= 740 && (
          <View style={styles.tiles} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {([null, null, '10%', '75%'] as const).map((crop, i) => (
              <View key={i} style={styles.tile}>
                {crop ? (
                  <Image source={ENTRY_PHOTO} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ left: '50%', top: crop }} />
                ) : (
                  <LockIcon size={22} color="#888888" />
                )}
              </View>
            ))}
          </View>
        )}

        {error ? (
          <Text style={styles.error} numberOfLines={3} maxFontSizeMultiplier={1.3}>{error}</Text>
        ) : (
          <View style={styles.gap} />
        )}

        <View style={styles.actions}>
          <AppleButton onPress={handleApple} />
          <EntryButton variant="google" height={52} label="Continue with Google" onPress={handleGoogle} loading={googleLoading} />
          <View style={styles.row}>
            <EntryButton height={52} label="Create account" onPress={() => navigation.navigate('SignUp')} style={styles.half} />
            <EntryButton height={52} variant="dark" label="Sign in" onPress={() => navigation.navigate('Login')} style={[styles.half, styles.signIn]} />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0A0A0A' },
  photo: { position: 'absolute', top: 0, left: 0, right: 0, height: '75%' },
  brand: { position: 'absolute', left: 16, fontSize: 26, fontWeight: '900', letterSpacing: -0.78, color: '#FFFFFF' },
  banner: {
    position: 'absolute', left: 16, right: 16, minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingLeft: 14, paddingRight: 4, borderRadius: 14, backgroundColor: '#33260F',
  },
  bannerText: { flex: 1, fontSize: 13, fontWeight: '600', color: '#FFD18A' },
  dismiss: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16 },
  pill: {
    alignSelf: 'flex-start', height: 28, flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, borderRadius: 100, backgroundColor: 'rgba(0,0,0,0.45)',
  },
  pillText: { fontSize: 13, fontWeight: '600', color: '#FFFFFF' },
  title: { marginTop: 10, fontSize: 32, fontWeight: '900', letterSpacing: -0.64, color: '#FFFFFF' },
  countdown: { marginTop: 5, flexDirection: 'row', gap: 14 },
  group: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  number: { fontSize: 40, fontWeight: '900', letterSpacing: -0.8, fontVariant: ['tabular-nums'], color: '#FFFFFF' },
  unit: { fontSize: 13, fontWeight: '500', color: 'rgba(255,255,255,0.75)' },
  opens: { marginTop: 12, fontSize: 14, fontWeight: '500', color: '#C8C8C8' },
  tiles: { marginTop: 15, flexDirection: 'row', gap: 8 },
  tile: {
    flex: 1, aspectRatio: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: '#1A1A1A',
    alignItems: 'center', justifyContent: 'center',
  },
  gap: { height: 24 },
  error: { marginVertical: 12, fontSize: 14, fontWeight: '500', textAlign: 'center', color: '#FF3B30' },
  actions: { gap: 10 },
  // 14 above this row, 10 between the buttons above it.
  row: { marginTop: 4, flexDirection: 'row', gap: 9 },
  half: { flex: 1 },
  signIn: { backgroundColor: '#1A1A1A' },
});
