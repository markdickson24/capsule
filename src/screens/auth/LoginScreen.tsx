import React, { useState, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, Keyboard } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AuthStackParamList } from '../../types/navigation';
import { supabase } from '../../lib/supabase';
import { signInWithGoogle } from '../../lib/googleAuth';
import { signInWithApple } from '../../lib/appleAuth';
import { isEmailNotConfirmed, mapAuthError } from '../../lib/authErrors';
import { Check } from '../../components/capsule/CapsuleIcons';
import AppleButton from '../../components/entry/AppleButton';
import MainButton from '../../components/MainButton';
import Consent from '../../components/entry/Consent';
import EntryBackdrop from '../../components/entry/EntryBackdrop';
import { GoogleG } from '../../components/entry/EntryIcons';
import EntryField from '../../components/entry/EntryField';
import EntrySheet, { EntrySheetHandle } from '../../components/entry/EntrySheet';
import { animateSheet } from '../../components/entry/keyboard';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

export default function LoginScreen({ navigation, route }: Props) {
  const [email, setEmail] = useState(route.params?.email ?? '');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [error, setErrorState] = useState('');
  // Only refused credentials mark the password field.
  const [rejected, setRejected] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const passwordRef = useRef<TextInput>(null);
  const sheet = useRef<EntrySheetHandle>(null);
  // A send that lands after backing out mustn't take over the sign-in form.
  const sent = showForgot && resetSent;

  // The sheet grows or shrinks with the message.
  function setError(message: string) {
    if (message || error) animateSheet();
    setErrorState(message);
  }

  function clearError() {
    setError('');
    setRejected(false);
  }

  async function handleLogin() {
    setRejected(false);
    if (!email.trim() || !password.trim()) {
      setError('Enter your email and password.');
      return;
    }
    setLoading(true);
    setError('');
    const { error: err } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setLoading(false);
    if (err) {
      // The email carries a code, so go where it can be typed.
      if (isEmailNotConfirmed(err)) {
        navigation.replace('SignUp', { confirmEmail: email.trim() });
        return;
      }
      setError(mapAuthError(err.message).message);
      setRejected(/invalid login credentials/i.test(err.message));
    }
  }

  async function handleForgot() {
    if (resetLoading) return;
    if (!resetEmail.trim()) { setError('Enter your email address.'); return; }
    setResetLoading(true);
    setError('');
    const { error: err } = await supabase.auth.resetPasswordForEmail(resetEmail.trim(), {
      redirectTo: 'capsule://reset-password',
    });
    setResetLoading(false);
    if (err) { setError(mapAuthError(err.message).message); return; }
    Keyboard.dismiss();
    animateSheet();
    setResetSent(true);
  }

  async function handleGoogle() {
    setGoogleLoading(true);
    clearError();
    const { error: err } = await signInWithGoogle();
    if (err) setError(err);
    setGoogleLoading(false);
  }

  async function handleApple() {
    if (appleLoading) return;
    setAppleLoading(true);
    clearError();
    const { error: err } = await signInWithApple();
    if (err) setError(err);
    setAppleLoading(false);
  }

  function openForgot() {
    clearError();
    sheet.current?.expectKeyboard();
    setShowForgot(true);
    if (!resetEmail) setResetEmail(email);
  }

  const errorText = error ? <Text style={styles.error} maxFontSizeMultiplier={1.3}>{error}</Text> : null;

  return (
    <EntrySheet
      ref={sheet}
      above={<EntryBackdrop />}
      title={showForgot ? 'Forgot password?' : 'Welcome back'}
      onClose={() => navigation.goBack()}
      extraBottom={sent ? 16 : 0}
    >
      {keyboardOpen => sent ? (
        <View key="sent">
          <View style={styles.sent}>
            <Check size={18} color="#30D158" />
            <Text style={styles.sentText} maxFontSizeMultiplier={1.3}>Check your email for a reset link.</Text>
          </View>
          <MainButton
            tone="secondary"
            label="Back to sign in"
            onPress={() => { animateSheet(); setShowForgot(false); setResetSent(false); setResetEmail(''); }}
            style={styles.sentBack}
          />
        </View>
      ) : showForgot ? (
        <View key="forgot" style={styles.first}>
          <EntryField
            label="Your email address"
            value={resetEmail}
            onChangeText={t => { setResetEmail(t); clearError(); }}
            autoCapitalize="none"
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            returnKeyType="send"
            onSubmitEditing={handleForgot}
            autoFocus
          />
          <MainButton label="Send reset link" onPress={handleForgot} loading={resetLoading} style={styles.submit} />
          {errorText}
          <TouchableOpacity
            style={error ? styles.afterError : styles.back}
            onPress={() => { clearError(); animateSheet(); setShowForgot(false); }}
            hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }}
            accessibilityRole="button"
          >
            <Text style={styles.quiet} maxFontSizeMultiplier={1.3}>Back to sign in</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View key="login" style={styles.first}>
          <EntryField
            label="Email"
            value={email}
            onChangeText={t => { setEmail(t); clearError(); }}
            autoCapitalize="none"
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
          <View style={styles.nextField}>
            <EntryField
              ref={passwordRef}
              label="Password"
              secure
              error={rejected}
              value={password}
              onChangeText={t => { setPassword(t); clearError(); }}
              textContentType="password"
              autoComplete="password"
              returnKeyType="go"
              onSubmitEditing={handleLogin}
            />
          </View>
          <MainButton label="Sign in" onPress={handleLogin} loading={loading} style={styles.submit} />
          {errorText}
          <TouchableOpacity style={error ? styles.afterError : styles.forgot} onPress={openForgot} hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }} accessibilityRole="button">
            <Text style={styles.quiet} maxFontSizeMultiplier={1.3}>Forgot password?</Text>
          </TouchableOpacity>

          {!keyboardOpen && (
            <>
              <View style={styles.divider}>
                <View style={styles.line} />
                <Text style={styles.or} maxFontSizeMultiplier={1.3}>or</Text>
                <View style={styles.line} />
              </View>
              <View style={styles.social}>
                <AppleButton onPress={handleApple} />
                <MainButton tone="secondary" icon={<GoogleG size={20} />} label="Continue with Google" onPress={handleGoogle} loading={googleLoading} />
              </View>
              <Consent />
              <TouchableOpacity style={styles.switch} onPress={() => navigation.replace('SignUp')} hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }} accessibilityRole="button">
                <Text style={styles.switchText} maxFontSizeMultiplier={1.3}>No account? <Text style={styles.switchLink}>Create one</Text></Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      )}
    </EntrySheet>
  );
}

const styles = StyleSheet.create({
  first: { marginTop: 17 },
  nextField: { marginTop: 10 },
  submit: { marginTop: 16 },
  error: { marginTop: 10, fontSize: 14, fontWeight: '500', textAlign: 'center', color: '#FF3B30' },
  forgot: { marginTop: 14, alignSelf: 'center' },
  afterError: { marginTop: 11, alignSelf: 'center' },
  back: { marginTop: 12, alignSelf: 'center' },
  quiet: { fontSize: 14, fontWeight: '600', color: '#888888' },
  divider: { marginTop: 17, flexDirection: 'row', alignItems: 'center', gap: 22 },
  line: { flex: 1, height: 1, backgroundColor: '#2A2A2A' },
  or: { fontSize: 13, fontWeight: '500', color: '#888888' },
  social: { marginTop: 14, gap: 10 },
  switch: { marginTop: 20, alignSelf: 'center' },
  switchText: { fontSize: 15, color: '#888888' },
  switchLink: { fontWeight: '700', color: '#FC6A5B' },
  sent: { marginTop: 17, flexDirection: 'row', alignItems: 'center', gap: 8 },
  sentText: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: '#30D158' },
  sentBack: { marginTop: 24 },
});
