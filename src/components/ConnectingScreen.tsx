import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import LoadingBrand from './LoadingBrand';
import MainButton from './MainButton';
import { MAX_FONT_SCALE } from '../lib/uiTokens';

/** The longest the button spins: the retry itself can outlast a user's patience. */
const BUSY_MAX_MS = 6000;

type Props = {
  onRetry: () => Promise<unknown>;
  onSignIn: () => void;
};

// A launch that couldn't restore the session yet. Not a signed-out screen.
export default function ConnectingScreen({ onRetry, onSignIn }: Props) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!busy) return;
    const cap = setTimeout(() => setBusy(false), BUSY_MAX_MS);
    return () => clearTimeout(cap);
  }, [busy]);

  function tryAgain() {
    setBusy(true);
    onRetry().finally(() => setBusy(false));
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.middle}>
        <LoadingBrand style={styles.brand} />
        <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>Can't connect</Text>
        <Text style={styles.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>Check your connection. We'll keep trying.</Text>
      </View>
      <MainButton label="Try again" onPress={tryAgain} loading={busy} />
      <MainButton tone="plain" label="Sign in again" onPress={onSignIn} style={styles.quiet} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#0A0A0A',
    padding: 24,
  },
  middle: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: {
    marginBottom: 32,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
    marginBottom: 8,
  },
  sub: {
    fontSize: 15,
    lineHeight: 21,
    color: '#888888',
    textAlign: 'center',
  },
  quiet: {
    marginTop: 4,
  },
});
