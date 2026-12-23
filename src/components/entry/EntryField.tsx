import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TextInputProps, TouchableOpacity, View } from 'react-native';
import { Eye, EyeOff } from './EntryIcons';

type Props = TextInputProps & {
  label: string;
  error?: boolean;
  /** A password field with a show/hide button. */
  secure?: boolean;
  accent?: string;
};

const EntryField = React.forwardRef<TextInput, Props>(function EntryField(
  { label, error = false, secure = false, accent = '#FC6A5B', style, ...rest }, ref,
) {
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text style={styles.label} maxFontSizeMultiplier={1.3}>{label}</Text>
      <View style={[styles.box, error && styles.boxError]}>
        <TextInput
          ref={ref}
          style={[styles.input, style]}
          secureTextEntry={secure && !shown}
          cursorColor={accent}
          selectionColor={accent}
          maxFontSizeMultiplier={1.3}
          accessibilityLabel={label}
          {...rest}
        />
        {secure && (
          <TouchableOpacity
            style={styles.eye}
            onPress={() => setShown(s => !s)}
            accessibilityRole="button"
            accessibilityLabel={shown ? 'Hide password' : 'Show password'}
            hitSlop={12}
          >
            {shown ? <EyeOff size={20} color="#888888" /> : <Eye size={20} color="#888888" />}
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
});

export default EntryField;

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontSize: 13, fontWeight: '500', color: '#888888' },
  // The border is always there, so showing an error doesn't move the text.
  box: { flexDirection: 'row', height: 52, borderRadius: 12, backgroundColor: '#242424', borderWidth: 1.5, borderColor: 'transparent' },
  boxError: { borderColor: '#FF3B30' },
  input: { flex: 1, paddingHorizontal: 14.5, fontSize: 16, color: '#FFFFFF' },
  eye: { justifyContent: 'center', paddingRight: 14.5 },
});
