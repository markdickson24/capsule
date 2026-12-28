import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { PRIVACY_URL, TERMS_URL } from '../../lib/legalLinks';
import { openLink } from '../../lib/openLink';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';

/** For the screens where Apple or Google can create an account in one tap. */
export default function Consent() {
  return (
    <Text style={styles.text} maxFontSizeMultiplier={MAX_FONT_SCALE}>
      By continuing you agree to our{' '}
      <Text style={styles.link} onPress={() => openLink(TERMS_URL)} accessibilityRole="link">Terms of Service</Text>{' '}and{' '}
      <Text style={styles.link} onPress={() => openLink(PRIVACY_URL)} accessibilityRole="link">Privacy Policy</Text>.
    </Text>
  );
}

const styles = StyleSheet.create({
  text: { marginTop: 12, alignSelf: 'center', maxWidth: 337, fontSize: 12, textAlign: 'center', color: '#888888' },
  link: { fontWeight: '700', color: '#FC6A5B' },
});
