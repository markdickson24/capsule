import React from 'react';
import { StyleSheet } from 'react-native';
import PressableScale from '../PressableScale';

/** The round icon button of the profile bars. */
export default function CircleButton({ label, onPress, color = '#1A1A1A', disabled, children }: {
  label: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <PressableScale
      style={[styles.circle, { backgroundColor: color }]}
      scaleTo={0.9}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {children}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
