import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';

/** Apple's own button, iOS only. */
export default function AppleButton({ onPress }: { onPress: () => void }) {
  if (Platform.OS !== 'ios') return null;
  return (
    <AppleAuthentication.AppleAuthenticationButton
      buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
      buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
      cornerRadius={26}
      style={styles.button}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({ button: { width: '100%', height: 52 } });
