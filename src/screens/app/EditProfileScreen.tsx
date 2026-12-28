import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView, Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { usePreventRemove, NavigationAction } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import ScreenHeader from '../../components/ScreenHeader';
import ConfirmModal from '../../components/ConfirmModal';
import RetryPrompt from '../../components/RetryPrompt';
import LoadingBrand from '../../components/LoadingBrand';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { useLoadingTimeout } from '../../hooks/useLoadingTimeout';
import { supabase } from '../../lib/supabase';
import { sessionStore } from '../../lib/sessionStore';
import { cache } from '../../lib/cache';
import { toast } from '../../lib/toast';
import { reportError } from '../../lib/sentry';
import { pickerErrorMessage, isICloudPickerError } from '../../lib/mediaErrors';
import { uploadAvatar } from '../../lib/uploadAvatar';
import {
  BIO_MAX, DISPLAY_NAME_MAX, EditableProfile, ProfileForm,
  formFromRow, isProfileDirty, profilePayload, validateProfile,
} from '../../lib/profileForm';
import { AppStackParamList } from '../../types/navigation';
import PersonAvatar from '../../components/profile/PersonAvatar';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';

type Props = NativeStackScreenProps<AppStackParamList, 'EditProfile'>;
type Row = EditableProfile & { id: string };

export default function EditProfileScreen({ navigation }: Props) {
  const { accentColor } = useTheme();
  const [row, setRow] = useState<Row | null>(null);
  const [form, setForm] = useState<ProfileForm | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  // The navigation the user attempted while there were unsaved changes.
  const [leaveAction, setLeaveAction] = useState<NavigationAction | null>(null);
  const savingRef = useRef(false);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setLoadFailed(false);
    try {
      const userId = sessionStore.get()?.user.id;
      if (!userId) throw new Error('No session');
      const { data, error: err } = await supabase
        .from('users')
        .select('id, display_name, bio, avatar_url, show_sealed_countdown, show_memories_timeline')
        .eq('id', userId)
        .single();
      if (err || !data) throw new Error(err?.message ?? 'No profile row');
      // A retry may have overtaken this request; never reset a form in use.
      if (request !== requestRef.current) return;
      setRow(data);
      setForm(formFromRow(data));
    } catch (e) {
      if (request !== requestRef.current) return;
      reportError(e, { where: 'EditProfileScreen.load' });
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
    return () => { requestRef.current++; };
  }, [load]);

  const loading = !form && !loadFailed;
  const { timedOut, reset: resetTimeout } = useLoadingTimeout(loading);

  const dirty = !!row && !!form && isProfileDirty(row, form);

  // Covers the back chevron, swipe back and hardware back. Leaving is ignored
  // while a save is in flight, so its outcome is never lost off screen.
  usePreventRemove(!saved && (dirty || saving), ({ data }) => {
    if (!savingRef.current) setLeaveAction(data.action);
  });

  // Declared after usePreventRemove so the guard is already off when this runs.
  useEffect(() => {
    if (saved) navigation.goBack();
  }, [saved, navigation]);

  function edit(patch: Partial<ProfileForm>) {
    setForm(current => (current ? { ...current, ...patch } : current));
    setError('');
  }

  async function pickAvatar() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    }).catch((err: unknown) => {
      // iCloud-only items reject with PHPhotosErrorDomain 3164 when they can't
      // be downloaded (REACT-NATIVE-3). Tell the user; only report the rest.
      if (!isICloudPickerError(err)) reportError(err, { where: 'Profile.pickAvatar' });
      toast.error(pickerErrorMessage(err));
      return null;
    });
    if (!result || result.canceled || !result.assets[0]) return;
    edit({ avatarUri: result.assets[0].uri });
  }

  function fail(message: string) {
    setError(message);
    toast.error(message);
    savingRef.current = false;
    setSaving(false);
  }

  async function save() {
    if (!row || !form || savingRef.current) return;
    const invalid = validateProfile(form);
    if (invalid) { setError(invalid); return; }
    savingRef.current = true;
    setSaving(true);
    setError('');

    let avatarUrl = row.avatar_url;
    if (form.avatarUri) {
      try {
        avatarUrl = await uploadAvatar(form.avatarUri);
      } catch (e) {
        reportError(e, { where: 'EditProfile.uploadAvatar' });
        fail("Couldn't upload your photo. Try again.");
        return;
      }
    }

    const { error: err } = await supabase
      .from('users')
      .update(profilePayload(form, avatarUrl))
      .eq('id', row.id);

    if (err) {
      fail("Couldn't save. Try again.");
      return;
    }
    cache.invalidate('profile');
    setSaved(true);
  }

  const saveDisabled = !form || saving || saved;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScreenHeader
        title="Edit profile"
        onBack={() => navigation.goBack()}
        right={
          <TouchableOpacity
            style={styles.saveBtn}
            onPress={save}
            disabled={saveDisabled}
            accessibilityRole="button"
            accessibilityState={{ disabled: saveDisabled, busy: saving }}
          >
            <Text
              style={[styles.saveText, { color: accentColor }, saveDisabled && styles.dimmed]}
              maxFontSizeMultiplier={1.3}
            >
              {saving ? 'Saving…' : 'Save'}
            </Text>
          </TouchableOpacity>
        }
      />

      {!form ? (
        loadFailed || timedOut ? (
          <RetryPrompt
            message={loadFailed ? "Couldn't load your profile" : undefined}
            onRetry={() => { resetTimeout(); load(); }}
          />
        ) : (
          <View style={styles.loading}><LoadingBrand /></View>
        )
      ) : (
        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          <TouchableOpacity
            style={styles.avatarWrap}
            onPress={pickAvatar}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Change photo"
          >
            <PersonAvatar id={row?.id ?? ''} name={form.displayName || '?'} url={form.avatarUri ?? row?.avatar_url ?? null} size={104} />
            <Text style={[styles.changePhoto, { color: accentColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>Change photo</Text>
          </TouchableOpacity>

          <View style={styles.field}>
            <View style={styles.labelRow}>
              <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>Display name</Text>
              <Text style={styles.counter} maxFontSizeMultiplier={MAX_FONT_SCALE}>{form.displayName.length}/{DISPLAY_NAME_MAX}</Text>
            </View>
            <TextInput
              style={styles.input}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              value={form.displayName}
              onChangeText={text => edit({ displayName: text })}
              placeholder="Your name"
              placeholderTextColor={PLACEHOLDER_COLOR}
              autoCorrect={false}
              maxLength={DISPLAY_NAME_MAX}
              editable={!saving}
              accessibilityLabel="Display name"
            />
          </View>

          <View style={styles.field}>
            <View style={styles.labelRow}>
              <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>Bio</Text>
              <Text style={styles.counter} maxFontSizeMultiplier={MAX_FONT_SCALE}>{form.bio.length}/{BIO_MAX}</Text>
            </View>
            <TextInput
              style={[styles.input, styles.bioInput]}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              multiline
              submitBehavior="blurAndSubmit"
              returnKeyType="done"
              value={form.bio}
              onChangeText={text => edit({ bio: text.replace(/\s*\n+\s*/g, ' ').slice(0, BIO_MAX) })}
              placeholder="A short tagline…"
              placeholderTextColor={PLACEHOLDER_COLOR}
              maxLength={BIO_MAX}
              editable={!saving}
              accessibilityLabel="Bio"
            />
          </View>

          {error ? <Text style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>{error}</Text> : null}

          <View style={styles.field}>
            <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">Show on your profile</Text>
            <View style={styles.card}>
              <ToggleRow
                title="Countdown"
                subtitle="Your next capsule to open"
                value={form.showSealedCountdown}
                onChange={value => edit({ showSealedCountdown: value })}
                disabled={saving}
                accent={accentColor}
              />
              <ToggleRow
                title="Memories timeline"
                subtitle="Photos from opened capsules"
                value={form.showMemoriesTimeline}
                onChange={value => edit({ showMemoriesTimeline: value })}
                disabled={saving}
                accent={accentColor}
              />
            </View>
          </View>
        </ScrollView>
      )}

      <ConfirmModal
        visible={!!leaveAction}
        title="Discard changes?"
        message="Your changes haven't been saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onCancel={() => setLeaveAction(null)}
        onConfirm={() => {
          const action = leaveAction;
          setLeaveAction(null);
          if (action) navigation.dispatch(action);
        }}
      />
    </SafeAreaView>
  );
}

function ToggleRow({ title, subtitle, value, onChange, disabled, accent }: {
  title: string;
  subtitle: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled: boolean;
  accent: string;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleText}>
        <Text style={styles.toggleTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>{title}</Text>
        <Text style={styles.toggleSubtitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>{subtitle}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: '#444444', true: accent }}
        thumbColor="#FFFFFF"
        ios_backgroundColor="#444444"
        accessibilityLabel={title}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0A0A0A' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  saveBtn: { minHeight: 44, minWidth: 44, paddingHorizontal: 12, alignItems: 'flex-end', justifyContent: 'center' },
  saveText: { fontSize: 16, fontWeight: '600' },
  dimmed: { opacity: 0.4 },
  body: { paddingTop: 16, paddingHorizontal: 24, paddingBottom: 40, gap: 20 },
  avatarWrap: { alignSelf: 'center', alignItems: 'center', gap: 12 },
  changePhoto: { fontSize: 15, fontWeight: '600' },
  field: { gap: 8 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { fontSize: 13, fontWeight: '600', color: '#888888' },
  counter: { fontSize: 13, color: '#888888' },
  input: {
    minHeight: 49, paddingHorizontal: 16, paddingVertical: 14,
    backgroundColor: '#1A1A1A', borderWidth: 1, borderColor: '#2A2A2A', borderRadius: 12,
    color: '#FFFFFF', fontSize: 16,
  },
  bioInput: { minHeight: 72, maxHeight: 120, textAlignVertical: 'top' },
  error: { color: '#FF3B30', fontSize: 14, textAlign: 'center' },
  card: { backgroundColor: '#1A1A1A', borderRadius: 16, overflow: 'hidden' },
  toggleRow: { minHeight: 66, paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  toggleText: { flex: 1 },
  toggleTitle: { fontSize: 16, color: '#FFFFFF' },
  toggleSubtitle: { fontSize: 13, color: '#888888', marginTop: 2 },
});
