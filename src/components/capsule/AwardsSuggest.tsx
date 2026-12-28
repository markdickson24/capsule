import React, { useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PressableScale from '../PressableScale';
import { useTheme, PLACEHOLDER_COLOR } from '../../context/ThemeContext';
import { springTo } from '../../lib/motion';
import { haptics } from '../../lib/haptics';
import { CapsuleAwards, SUGGEST_MAX, SUGGEST_MIN } from '../../hooks/useCapsuleAwards';
import type { SuperlativeTargetType } from '../../types/database';
import { ImageIcon, Users } from './CapsuleIcons';
import { styles as shared } from './AwardsParts';
import MainButton from '../MainButton';
import { MAX_FONT_SCALE } from '../../lib/uiTokens';

const TARGETS = [
  { value: 'person', label: 'Person', Icon: Users },
  { value: 'media', label: 'Photo or video', Icon: ImageIcon },
] as const;

/** The "Suggest an award" page. Mounted afresh for each push. */
export default function AwardsSuggest({ awards, onBusy, onDone }: {
  awards: CapsuleAwards; onBusy: (busy: boolean) => void; onDone: () => void;
}) {
  const { accentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const [label, setLabel] = useState('');
  const [target, setTarget] = useState<SuperlativeTargetType>('person');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [keyboard, setKeyboard] = useState(0);
  const input = useRef<TextInput>(null);
  const lift = useRef(new Animated.Value(0)).current;

  // The sheet already pads its bottom; only lift by what the keyboard covers past that.
  const covered = Math.max(0, keyboard - Math.max(insets.bottom + 8, 24) + 12);

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', e => setKeyboard(e.endCoordinates.height));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(0));
    // Focus once the page has slid in; autoFocus would fight the push.
    const focus = setTimeout(() => input.current?.focus(), 300);
    return () => { show.remove(); hide.remove(); clearTimeout(focus); };
  }, []);

  useEffect(() => { springTo(lift, -covered, 'morph'); }, [covered]);

  const length = label.trim().length;
  const valid = length >= SUGGEST_MIN && length <= SUGGEST_MAX;

  async function submit() {
    setSubmitting(true);
    onBusy(true);
    setError('');
    const message = await awards.suggest(label, target);
    setSubmitting(false);
    onBusy(false);
    if (message) setError(message);
    else onDone();
  }

  return (
    <View style={styles.page}>
      <ScrollView
        style={styles.page}
        contentContainerStyle={[styles.fields, { paddingBottom: covered }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={shared.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>Voting opens once enough people upvote it.</Text>
        <TextInput
          ref={input}
          style={styles.input}
          value={label}
          onChangeText={setLabel}
          placeholder="e.g. Best dance moves"
          placeholderTextColor={PLACEHOLDER_COLOR}
          maxLength={SUGGEST_MAX}
          accessibilityLabel="Award name"
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        />
        <Text style={styles.count} maxFontSizeMultiplier={MAX_FONT_SCALE}>{length}/{SUGGEST_MAX}</Text>
        <Text style={shared.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>Award goes to a…</Text>
        <View style={styles.toggle}>
          {TARGETS.map(({ value, label: name, Icon }) => {
            const on = target === value;
            return (
              <PressableScale
                key={value}
                style={[styles.option, on && { borderColor: accentColor }]}
                onPress={() => { haptics.selection(); setTarget(value); }}
                haptic={false}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={name}
              >
                <Icon size={18} color={on ? accentColor : '#888888'} />
                <Text style={[styles.optionText, on && { color: accentColor }]} maxFontSizeMultiplier={1.3}>{name}</Text>
              </PressableScale>
            );
          })}
        </View>
        {error ? <Text style={shared.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>{error}</Text> : null}
      </ScrollView>
      <Animated.View style={{ transform: [{ translateY: lift }] }}>
        <MainButton label="Add suggestion" onPress={submit} disabled={!valid} loading={submitting} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  fields: { gap: 10 },
  input: {
    backgroundColor: '#0A0A0A', borderRadius: 12, borderWidth: 1, borderColor: '#2A2A2A',
    paddingHorizontal: 16, paddingVertical: 14, color: '#FFFFFF', fontSize: 16,
  },
  count: { color: '#888888', fontSize: 11, textAlign: 'right' },
  toggle: { flexDirection: 'row', gap: 8 },
  option: {
    flex: 1, height: 48, borderRadius: 12, borderWidth: 1, borderColor: '#2A2A2A', backgroundColor: '#0A0A0A',
    flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
  },
  optionText: { color: '#888888', fontSize: 14, fontWeight: '600' },
});
