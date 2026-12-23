import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

export type Dot = 'next' | 'now' | 'past';

/** One step of the timeline. Each row draws its own piece of the rail. */
export default function TimelineRow({ label, dot, railAbove, railBelow, children }: {
  label?: string;
  dot?: Dot;
  /** The rail runs from the first dot to the last. */
  railAbove: boolean;
  railBelow: boolean;
  children?: React.ReactNode;
}) {
  const { accentColor } = useTheme();
  return (
    <View style={[styles.row, !!children && styles.spaced]}>
      {railAbove && <View style={[styles.rail, dot ? styles.toDot : styles.through]} />}
      {railBelow && <View style={[styles.rail, dot ? styles.fromDot : styles.through]} />}
      {dot && (
        <View style={[
          styles.dot,
          dot === 'next' ? styles.next : { backgroundColor: dot === 'now' ? accentColor : '#888888' },
        ]} />
      )}
      {label && (
        <Text style={[styles.label, dot === 'now' && { color: accentColor }]} maxFontSizeMultiplier={1.2}>{label}</Text>
      )}
      {children && <View style={!!label && styles.card}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingLeft: 48, paddingRight: 16 },
  spaced: { paddingBottom: 18 },
  rail: { position: 'absolute', left: 25, width: 2, backgroundColor: '#2A2A2A' },
  toDot: { top: 0, height: 8 },
  fromDot: { top: 8, bottom: 0 },
  through: { top: 0, bottom: 0 },
  dot: { position: 'absolute', left: 19, top: 1, width: 14, height: 14, borderRadius: 7 },
  next: { backgroundColor: '#0A0A0A', borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#888888' },
  label: { fontSize: 13, lineHeight: 16, fontWeight: '600', color: '#888888' },
  card: { marginTop: 8 },
});
