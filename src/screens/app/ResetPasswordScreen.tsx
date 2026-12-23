import React, { useState, useRef } from 'react';
import { View, Text, StyleSheet, TextInput, Keyboard } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppStackParamList } from '../../types/navigation';
import { supabase } from '../../lib/supabase';
import { mapAuthError } from '../../lib/authErrors';
import { useTheme } from '../../context/ThemeContext';
import PasswordRequirements, { isPasswordValid } from '../../components/PasswordRequirements';
import { Check } from '../../components/capsule/CapsuleIcons';
import EntryBackdrop from '../../components/entry/EntryBackdrop';
import EntryButton from '../../components/entry/EntryButton';
import EntryField from '../../components/entry/EntryField';
import EntrySheet from '../../components/entry/EntrySheet';
import { animateSheet } from '../../components/entry/keyboard';

type Props = NativeStackScreenProps<AppStackParamList, 'ResetPassword'>;

const TOO_SHORT = 'Password must be at least 8 characters.';
const MISMATCH = 'Passwords do not match.';

export default function ResetPasswordScreen({ navigation }: Props) {
  const { accentColor, onAccentColor } = useTheme();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setErrorState] = useState('');
  const [done, setDone] = useState(false);
  const confirmRef = useRef<TextInput>(null);

  // The sheet grows or shrinks with the message.
  function setError(message: string) {
    if (message || error) animateSheet();
    setErrorState(message);
  }

  async function handleReset() {
    setError('');
    if (!isPasswordValid(password)) { setError(TOO_SHORT); return; }
    if (password !== confirm) { setError(MISMATCH); return; }

    setLoading(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setLoading(false);

    // Unknown messages pass through unchanged; a dead network gets plain words.
    if (err) { setError(mapAuthError(err.message).message); return; }
    Keyboard.dismiss();
    animateSheet();
    setDone(true);
  }

  return (
    <EntrySheet
      backdrop={<EntryBackdrop variant="gradient" />}
      title={done ? 'Password updated' : 'Set new password'}
      subtitle={done ? undefined : 'Choose something you’ll remember.'}
      headerRight={done ? <View style={styles.tick}><Check size={20} color="#0A0A0A" /></View> : undefined}
      extraBottom={done ? 10 : 0}
    >
      {done ? (
        <View key="done">
          <Text style={styles.allSet} maxFontSizeMultiplier={1.3}>You’re all set. Go ahead and use the app.</Text>
          <EntryButton
            label="Continue"
            color={accentColor}
            textColor={onAccentColor}
            onPress={() => navigation.replace('Tabs', undefined)}
            style={styles.continue}
          />
        </View>
      ) : (
        <View key="form" style={styles.first}>
          <EntryField
            label="New password"
            secure
            accent={accentColor}
            error={error === TOO_SHORT}
            value={password}
            onChangeText={t => {
              if (!t !== !password) animateSheet(); // the rule row comes or goes
              setPassword(t);
              setError('');
            }}
            textContentType="newPassword"
            autoComplete="new-password"
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => confirmRef.current?.focus()}
          />
          {password.length > 0 && (
            <View style={styles.rule}>
              <PasswordRequirements password={password} />
            </View>
          )}
          <View style={styles.nextField}>
            <EntryField
              ref={confirmRef}
              label="Confirm password"
              secure
              accent={accentColor}
              error={error === MISMATCH}
              value={confirm}
              onChangeText={t => { setConfirm(t); setError(''); }}
              textContentType="newPassword"
              autoComplete="new-password"
              returnKeyType="go"
              onSubmitEditing={handleReset}
            />
          </View>
          {error ? <Text style={styles.error} maxFontSizeMultiplier={1.3}>{error}</Text> : null}
          <EntryButton
            label="Update password"
            color={accentColor}
            textColor={onAccentColor}
            onPress={handleReset}
            loading={loading}
            style={styles.submit}
          />
        </View>
      )}
    </EntrySheet>
  );
}

const styles = StyleSheet.create({
  first: { marginTop: 17 },
  rule: { marginTop: 8 },
  nextField: { marginTop: 14 },
  error: { marginTop: 10, fontSize: 14, fontWeight: '500', textAlign: 'center', color: '#FF3B30' },
  submit: { marginTop: 15 },
  tick: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#30D158', alignItems: 'center', justifyContent: 'center' },
  allSet: { marginTop: 13, fontSize: 15, fontWeight: '500', color: '#888888' },
  continue: { marginTop: 34 },
});
