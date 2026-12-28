import React from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { Camera } from '../capsule/CapsuleIcons';
import MainButton from '../MainButton';
import PersonAvatar from '../profile/PersonAvatar';
import { Person } from '../entry/EntryIcons';
import EntrySheet from '../entry/EntrySheet';
import OnboardingBackdrop from './OnboardingBackdrop';
import { onAccent } from '../../lib/accentContrast';
import { personColor } from '../../lib/personColor';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';

export default function NameStep({ userId, name, onName, avatarUri, onPickPhoto, error, onNext }: {
  userId: string;
  name: string;
  onName: (name: string) => void;
  avatarUri: string | null;
  onPickPhoto: () => void;
  error: string;
  onNext: () => void;
}) {
  const { accentColor } = useTheme();
  const color = personColor(userId);
  const photoLabel = avatarUri ? 'Change photo' : 'Add a photo (optional)';

  return (
    <EntrySheet backdrop={<OnboardingBackdrop occasion="wedding" step={1} />} title="What's your name?">
      <View style={styles.row}>
        <TouchableOpacity onPress={onPickPhoto} accessibilityRole="button" accessibilityLabel={photoLabel}>
          {avatarUri || name.trim() ? (
            <PersonAvatar id={userId} name={name} url={avatarUri} size={64} fontSize={26} />
          ) : (
            <View style={[styles.face, { backgroundColor: color }]}>
              <Person size={26} color={onAccent(color)} />
            </View>
          )}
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
      <TouchableOpacity style={styles.link} onPress={onPickPhoto} accessible={false} hitSlop={{ top: 14, bottom: 14 }}>
        <Text style={[styles.linkText, { color: accentColor }]} maxFontSizeMultiplier={1.3}>{photoLabel}</Text>
      </TouchableOpacity>

      <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>This is how friends see you.</Text>
      {error ? <Text style={styles.error} maxFontSizeMultiplier={1.3}>{error}</Text> : null}
      <MainButton label="Next" onPress={onNext} style={styles.next} />
    </EntrySheet>
  );
}

const styles = StyleSheet.create({
  row: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  face: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute', left: 42, top: 37, width: 26, height: 26, borderRadius: 13, backgroundColor: '#2A2A2A',
    borderWidth: 2, borderColor: '#1A1A1A', alignItems: 'center', justifyContent: 'center',
  },
  input: { flex: 1, height: 52, borderRadius: 14, backgroundColor: '#242424', paddingHorizontal: 16, fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  link: { marginTop: 12, alignSelf: 'flex-start' },
  linkText: { fontSize: 13, fontWeight: '600' },
  hint: { marginTop: 12, fontSize: 13, fontWeight: '500', color: '#888888' },
  error: { marginTop: 12, fontSize: 14, fontWeight: '500', textAlign: 'center', color: '#FF3B30' },
  next: { marginTop: 12 },
});
