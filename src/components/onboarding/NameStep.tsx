import React from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { Camera } from '../capsule/CapsuleIcons';
import EntryButton from '../entry/EntryButton';
import { Person } from '../entry/EntryIcons';
import EntrySheet from '../entry/EntrySheet';
import OnboardingBackdrop from './OnboardingBackdrop';

export default function NameStep({ name, onName, avatarUri, onPickPhoto, error, onNext }: {
  name: string;
  onName: (name: string) => void;
  avatarUri: string | null;
  onPickPhoto: () => void;
  error: string;
  onNext: () => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const initial = name.trim().charAt(0).toUpperCase();
  const photoLabel = avatarUri ? 'Change photo' : 'Add a photo (optional)';

  const face = (size: number, fontSize: number) => avatarUri ? (
    <Image source={avatarUri} style={{ width: size, height: size, borderRadius: size / 2 }} />
  ) : (
    <View style={[styles.face, { width: size, height: size, borderRadius: size / 2, backgroundColor: accentColor }]}>
      {initial
        ? <Text style={[styles.initial, { fontSize, color: onAccentColor }]} maxFontSizeMultiplier={1.3}>{initial}</Text>
        : <Person size={fontSize} color={onAccentColor} />}
    </View>
  );

  return (
    <EntrySheet backdrop={<OnboardingBackdrop occasion="wedding" step={1} />} title="First things first — who are you?">
      <View style={styles.row}>
        <TouchableOpacity onPress={onPickPhoto} accessibilityRole="button" accessibilityLabel={photoLabel}>
          {face(64, 26)}
          <View style={styles.badge}><Camera size={14} color="#FFFFFF" /></View>
        </TouchableOpacity>
        <TextInput
          style={styles.input}
          placeholder="Display name"
          placeholderTextColor={PLACEHOLDER_COLOR}
          value={name}
          onChangeText={onName}
          autoCapitalize="words"
          maxLength={30}
          returnKeyType="next"
          onSubmitEditing={onNext}
          cursorColor={accentColor}
          selectionColor={accentColor}
          maxFontSizeMultiplier={1.3}
          accessibilityLabel="Display name"
        />
      </View>
      {/* The photo above already says this to VoiceOver. */}
      <TouchableOpacity style={styles.link} onPress={onPickPhoto} accessible={false} hitSlop={8}>
        <Text style={[styles.linkText, { color: accentColor }]} maxFontSizeMultiplier={1.3}>{photoLabel}</Text>
      </TouchableOpacity>

      <View style={styles.preview}>
        {face(36, 15)}
        <View style={styles.previewText}>
          <Text style={styles.previewName} numberOfLines={1} maxFontSizeMultiplier={1.3}>{name.trim() || 'Your name'}</Text>
          <Text style={styles.previewMeta} numberOfLines={1} maxFontSizeMultiplier={1.3}>added 3 photos · just now</Text>
        </View>
      </View>
      <Text style={styles.hint}>This is how friends see you inside a capsule.</Text>
      {error ? <Text style={styles.error} maxFontSizeMultiplier={1.3}>{error}</Text> : null}
      <EntryButton label="Next" height={48} color={accentColor} textColor={onAccentColor} onPress={onNext} style={styles.next} />
    </EntrySheet>
  );
}

const styles = StyleSheet.create({
  row: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  face: { alignItems: 'center', justifyContent: 'center' },
  initial: { fontWeight: '700' },
  badge: {
    position: 'absolute', left: 42, top: 37, width: 26, height: 26, borderRadius: 13, backgroundColor: '#2A2A2A',
    borderWidth: 2, borderColor: '#1A1A1A', alignItems: 'center', justifyContent: 'center',
  },
  input: { flex: 1, height: 52, borderRadius: 14, backgroundColor: '#242424', paddingHorizontal: 16, fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  link: { marginTop: 12, alignSelf: 'flex-start' },
  linkText: { fontSize: 13, fontWeight: '600' },
  preview: { marginTop: 12, height: 56, borderRadius: 16, backgroundColor: '#0A0A0A', padding: 10, paddingLeft: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  previewText: { flex: 1, gap: 4 },
  previewName: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  previewMeta: { fontSize: 13, fontWeight: '500', color: '#888888' },
  hint: { marginTop: 12, fontSize: 13, fontWeight: '500', color: '#888888' },
  error: { marginTop: 12, fontSize: 14, fontWeight: '500', textAlign: 'center', color: '#FF3B30' },
  next: { marginTop: 12 },
});
