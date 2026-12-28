import React, { useState, useEffect, useRef } from 'react';
import LoadingBrand from '../../components/LoadingBrand';
import { View, Text, StyleSheet, TouchableOpacity, TextInput } from 'react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { AuthStackParamList } from '../../types/navigation';
import { supabase } from '../../lib/supabase';
import { AUTH_NETWORK_MESSAGE, isAuthNetworkError, mapAuthError } from '../../lib/authErrors';
import { PRIVACY_URL, TERMS_URL } from '../../lib/legalLinks';
import { openLink } from '../../lib/openLink';
import PasswordRequirements, { isPasswordValid } from '../../components/PasswordRequirements';
import MainButton from '../../components/MainButton';
import EntryBackdrop from '../../components/entry/EntryBackdrop';
import EntryField from '../../components/entry/EntryField';
import EntrySheet, { EntrySheetHandle } from '../../components/entry/EntrySheet';
import { animateSheet } from '../../components/entry/keyboard';

type Props = {
  navigation: NativeStackNavigationProp<AuthStackParamList, 'SignUp'>;
  route?: RouteProp<AuthStackParamList, 'SignUp'>;
};

const RESEND_COOLDOWN_S = 60;
const TOO_SHORT = 'Password must be at least 8 characters.';

export default function SignUpScreen({ navigation, route }: Props) {
  // Set when Login sends over an account that never entered its code.
  const confirmEmail = route?.params?.confirmEmail;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const passwordRef = useRef<TextInput>(null);
  const [loading, setLoading] = useState(false);
  const [error, setErrorState] = useState('');
  const [errorAction, setErrorAction] = useState<'signIn' | undefined>(undefined);

  // Set once signUp succeeds with no session (email confirmation required).
  // Replaces the form entirely — dead-ending on "check your email" with the
  // password field still filled in and a live "Create Account" button (a
  // second tap just yields a confusing "already registered" error) is the
  // single highest-stakes funnel step for a brand-new, zero-investment user.
  const [pendingEmail, setPendingEmail] = useState<string | null>(confirmEmail ?? null);
  // From Login nothing has gone out yet, so don't say it has.
  const [codeSent, setCodeSent] = useState(!confirmEmail);
  const askedForCode = useRef(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessageState] = useState('');

  // Email-OTP verification (the "Confirm signup" email carries a 6-digit code —
  // {{ .Token }} — not a link). verifyOtp returns a session on success, so the
  // user is signed straight in; useAuth's onAuthStateChange then swaps to the
  // AppNavigator → Onboarding, with no separate Login step.
  const [otp, setOtp] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyErrorState] = useState('');
  const sheet = useRef<EntrySheetHandle>(null);
  const codeRef = useRef<TextInput>(null);

  // The sheet grows or shrinks with these messages.
  function setError(message: string) {
    if (message || error) animateSheet();
    setErrorState(message);
  }
  function setResendMessage(message: string) {
    if (message || resendMessage) animateSheet();
    setResendMessageState(message);
  }
  function setVerifyError(message: string) {
    if (message || verifyError) animateSheet();
    setVerifyErrorState(message);
  }

  // Disabling the field while it verified dropped the keyboard.
  useEffect(() => {
    if (!verifying && verifyError) codeRef.current?.focus();
  }, [verifying, verifyError]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => setResendCooldown(s => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [resendCooldown > 0]);

  useEffect(() => {
    if (!confirmEmail || askedForCode.current) return;
    askedForCode.current = true;
    handleResend();
  }, []);

  async function handleSignUp() {
    setError('');
    setErrorAction(undefined);
    if (!email.trim() || !password.trim()) {
      setError('Fill in all fields.');
      return;
    }
    if (!isPasswordValid(password)) {
      setError(TOO_SHORT);
      return;
    }

    setLoading(true);
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
    });
    setLoading(false);

    if (signUpError) {
      const mapped = mapAuthError(signUpError.message);
      setError(mapped.message);
      setErrorAction(mapped.action);
    } else if (data.session === null) {
      // Supabase's anti-enumeration behavior: a session-less "success" for an
      // email that already belongs to a confirmed account comes back with an
      // obfuscated user whose `identities` array is empty (rather than the
      // "already registered" error a direct duplicate signUp would throw).
      // Route it through the same mapper/copy as that error path instead of
      // showing a "check your email" screen for an email that's never coming.
      if (data.user?.identities?.length === 0) {
        const mapped = mapAuthError('already registered');
        setError(mapped.message);
        setErrorAction(mapped.action);
      } else {
        sheet.current?.expectKeyboard();
        setPendingEmail(email.trim());
        setCodeSent(true);
        setResendCooldown(RESEND_COOLDOWN_S);
      }
    }
  }

  async function handleResend() {
    if (!pendingEmail || resendCooldown > 0 || resendLoading) return;
    setResendLoading(true);
    setResendMessage('');
    setVerifyError('');
    const { error: resendError } = await supabase.auth.resend({
      type: 'signup',
      email: pendingEmail,
    });
    setResendLoading(false);
    if (resendError) {
      setResendMessage(isAuthNetworkError(resendError) ? AUTH_NETWORK_MESSAGE : "Couldn't send a new code. Try again in a moment.");
    } else {
      setCodeSent(true);
      setResendMessage('New code sent.');
      setResendCooldown(RESEND_COOLDOWN_S);
    }
  }

  // Verify the 6-digit signup code. On success verifyOtp sets the session, and
  // useAuth swaps AuthNavigator → AppNavigator automatically — no manual nav.
  async function handleVerify(code: string) {
    if (!pendingEmail || verifying || code.length !== 6) return;
    setVerifying(true);
    setVerifyError('');
    const { error: verifyErr } = await supabase.auth.verifyOtp({
      email: pendingEmail,
      token: code,
      type: 'signup',
    });
    if (verifyErr) {
      // The code was never checked: keep it for another try.
      if (isAuthNetworkError(verifyErr)) {
        setVerifyError(AUTH_NETWORK_MESSAGE);
        setVerifying(false);
        return;
      }
      // Wrong/expired codes come back as "Token has expired or is invalid".
      setVerifyError('That code is invalid or expired. Check it, or resend a new one.');
      setOtp('');
      setVerifying(false);
    }
    // On success: leave `verifying` true — the screen unmounts as the session
    // lands, so flipping it back would just flash the button first.
  }

  function onOtpChange(text: string) {
    const digits = text.replace(/[^0-9]/g, '').slice(0, 6);
    setOtp(digits);
    if (verifyError) setVerifyError('');
    // Auto-submit the moment 6 digits are present (typed or autofilled).
    if (digits.length === 6) handleVerify(digits);
  }

  function clearError() {
    setError('');
    setErrorAction(undefined);
  }

  const resendLive = resendCooldown <= 0;

  return (
    <EntrySheet
      ref={sheet}
      above={<EntryBackdrop />}
      title={pendingEmail ? 'Enter your code' : 'Create account'}
      onClose={pendingEmail ? undefined : () => navigation.goBack()}
    >
      {keyboardOpen => pendingEmail ? (
        <View key="code">
          <Text style={styles.sentTo} maxFontSizeMultiplier={1.3}>{codeSent ? 'We sent a 6-digit code to' : 'Enter the 6-digit code for'}</Text>
          <Text style={styles.sentEmail} maxFontSizeMultiplier={1.3}>{pendingEmail}</Text>

          {/* One real input, so SMS/mail autofill and VoiceOver work; the digits are drawn over it. */}
          <View style={[styles.code, verifyError ? styles.codeError : null]}>
            <TextInput
              ref={codeRef}
              style={styles.codeInput}
              value={otp}
              onChangeText={onOtpChange}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              editable={!verifying}
              caretHidden
              selectionColor="transparent"
              accessibilityLabel="6-digit verification code"
              returnKeyType="done"
              onSubmitEditing={() => handleVerify(otp)}
            />
            <View
              style={styles.codeOverlay}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Text style={styles.digits} maxFontSizeMultiplier={1.3}>
                {otp}
                <Text style={styles.dots}>{'•'.repeat(6 - otp.length)}</Text>
              </Text>
            </View>
          </View>

          {verifyError ? <Text style={styles.message} maxFontSizeMultiplier={1.3}>{verifyError}</Text> : null}
          {resendMessage ? (
            <Text style={[styles.message, resendMessage === 'New code sent.' && styles.good]} maxFontSizeMultiplier={1.3}>
              {resendMessage}
            </Text>
          ) : null}

          <MainButton
            label="Continue"
            onPress={() => handleVerify(otp)}
            loading={verifying}
            disabled={otp.length !== 6}
            style={verifyError || resendMessage ? styles.verifyAfterMessage : styles.verify}
          />

          <TouchableOpacity style={styles.resend} onPress={handleResend} disabled={resendLoading || !resendLive} hitSlop={{ top: 16, bottom: 7, left: 12, right: 12 }} accessibilityRole="button">
            {resendLoading ? (
              <LoadingBrand size="small" color="#FC6A5B" />
            ) : (
              <Text style={[styles.resendText, resendLive && styles.accent]} maxFontSizeMultiplier={1.3}>
                {resendLive ? 'Resend code' : `Resend code (${resendCooldown}s)`}
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.different}
            onPress={() => {
              if (confirmEmail) { navigation.replace('Login'); return; }
              animateSheet(); setPendingEmail(null); setOtp(''); setVerifyError(''); setResendMessage('');
            }}
            disabled={verifying}
            hitSlop={{ top: 8, bottom: 14, left: 12, right: 12 }}
            accessibilityRole="button"
          >
            <Text style={styles.differentText} maxFontSizeMultiplier={1.3}>Use a different email</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View key="form" style={styles.first}>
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
              error={error === TOO_SHORT}
              value={password}
              onChangeText={t => {
                if (!t !== !password) animateSheet(); // the rule row comes or goes
                setPassword(t);
                clearError();
              }}
              textContentType="newPassword"
              autoComplete="new-password"
              returnKeyType="go"
              onSubmitEditing={handleSignUp}
            />
          </View>
          {password.length > 0 && (
            <View style={styles.rule}>
              <PasswordRequirements password={password} />
            </View>
          )}

          <MainButton label="Create account" onPress={handleSignUp} loading={loading} style={styles.submit} />

          {error ? (
            <View style={styles.errorWrap}>
              <Text style={styles.error} maxFontSizeMultiplier={1.3}>{error}</Text>
              {errorAction === 'signIn' && (
                <TouchableOpacity onPress={() => navigation.replace('Login', { email: email.trim() })} hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }} accessibilityRole="button">
                  <Text style={styles.signInInstead} maxFontSizeMultiplier={1.3}>Sign in instead</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null}

          <Text style={[styles.consent, error ? styles.consentAfterError : null]} maxFontSizeMultiplier={1.3}>
            By creating an account you agree to our{' '}
            <Text style={styles.consentLink} onPress={() => openLink(TERMS_URL)}>
              Terms of Service
            </Text>{' '}
            and{' '}
            <Text style={styles.consentLink} onPress={() => openLink(PRIVACY_URL)}>
              Privacy Policy
            </Text>
            .
          </Text>

          {!keyboardOpen && (
            <TouchableOpacity style={styles.switch} onPress={() => navigation.replace('Login')} hitSlop={{ top: 14, bottom: 14, left: 12, right: 12 }} accessibilityRole="button">
              <Text style={styles.switchText} maxFontSizeMultiplier={1.3}>Already have an account? <Text style={styles.switchLink}>Sign in</Text></Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </EntrySheet>
  );
}

const styles = StyleSheet.create({
  first: { marginTop: 17 },
  nextField: { marginTop: 10 },
  rule: { marginTop: 10 },
  submit: { marginTop: 18 },
  errorWrap: { marginTop: 10, alignItems: 'center', gap: 8 },
  error: { fontSize: 14, fontWeight: '500', textAlign: 'center', color: '#FF3B30' },
  signInInstead: { fontSize: 14, fontWeight: '600', color: '#FC6A5B' },
  consent: { marginTop: 12, alignSelf: 'center', maxWidth: 337, fontSize: 12, textAlign: 'center', color: '#888888' },
  consentAfterError: { marginTop: 11 },
  consentLink: { fontWeight: '700', color: '#FC6A5B' },
  switch: { marginTop: 28, alignSelf: 'center' },
  switchText: { fontSize: 15, color: '#888888' },
  switchLink: { fontWeight: '700', color: '#FC6A5B' },
  sentTo: { marginTop: 7, fontSize: 14, fontWeight: '500', color: '#888888' },
  sentEmail: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  code: { marginTop: 18, height: 72, borderRadius: 12, borderWidth: 1.5, borderColor: '#FC6A5B', backgroundColor: '#242424' },
  codeError: { borderColor: '#FF3B30' },
  codeInput: { ...StyleSheet.absoluteFillObject, color: 'transparent', fontSize: 32, textAlign: 'center' },
  // The left padding balances the spacing after the last digit.
  codeOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', paddingLeft: 14 },
  digits: { fontSize: 32, fontWeight: '700', letterSpacing: 14, color: '#FFFFFF' },
  dots: { color: '#888888' },
  message: { marginTop: 10, fontSize: 14, fontWeight: '500', textAlign: 'center', color: '#FF3B30' },
  good: { color: '#30D158' },
  verify: { marginTop: 16 },
  verifyAfterMessage: { marginTop: 10 },
  resend: { marginTop: 16, alignSelf: 'center' },
  resendText: { fontSize: 14, fontWeight: '600', color: '#888888' },
  accent: { color: '#FC6A5B' },
  different: { marginTop: 15, alignSelf: 'center' },
  differentText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
});
