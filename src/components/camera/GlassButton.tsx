import React from 'react';
import { StyleProp, StyleSheet, ViewStyle } from 'react-native';
import PressableScale from '../PressableScale';
import { useTheme } from '../../context/ThemeContext';

/** A round 44pt icon button over the viewfinder. `active` fills it with the accent. */
export default function GlassButton({ label, onPress, active, style, children }: {
  label: string;
  onPress: () => void;
  active?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const { accentColor } = useTheme();
  return (
    <PressableScale
      style={[styles.button, active && { backgroundColor: accentColor, borderWidth: 0 }, style]}
      haptic={false}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {children}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.32)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
});
