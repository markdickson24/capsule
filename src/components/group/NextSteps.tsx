import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { pausedNote, whatHappensNext, FormMode, ScheduleDraft } from '../../lib/groupSchedule';

export default function NextSteps({ draft, people, now, mode, paused, collecting, changed }: {
  draft: ScheduleDraft;
  people: number;
  now: number;
  mode: FormMode;
  paused: boolean;
  collecting: number | null;
  changed: boolean;
}) {
  const { accentColor } = useTheme();
  const rows = paused ? [] : whatHappensNext({ draft, people, now, mode, collecting, changed });
  return (
    <View>
      <Text style={styles.heading} maxFontSizeMultiplier={1.3} accessibilityRole="header">What happens next</Text>
      {paused ? (
        <View style={styles.paused}>
          <Text style={styles.pausedTitle} maxFontSizeMultiplier={1.3}>Nothing, while it’s paused</Text>
          <Text style={styles.sub} maxFontSizeMultiplier={1.3}>{pausedNote(draft, now, collecting)}</Text>
        </View>
      ) : rows.map((row, i) => (
        <View key={row.title} style={styles.row} accessible>
          {i > 0 && <View style={[styles.line, styles.lineAbove]} />}
          {i < rows.length - 1 && <View style={[styles.line, styles.lineBelow]} />}
          <View style={[styles.dot, row.now && { backgroundColor: accentColor }]} />
          {row.when ? (
            <Text style={[styles.when, row.now && { color: accentColor }]} maxFontSizeMultiplier={1.2}>{row.when}</Text>
          ) : null}
          <View style={[styles.text, !row.when && styles.undated]}>
            <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.2}>{row.title}</Text>
            <Text style={styles.sub} numberOfLines={2} maxFontSizeMultiplier={1.2}>{row.sub}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 17, fontWeight: '700', color: '#FFFFFF', marginBottom: 12 },
  // The dot sits at x 18 of the screen, the date at 44 and the text at 140; the page pads 16.
  row: { flexDirection: 'row', alignItems: 'flex-start', minHeight: 54 },
  dot: { position: 'absolute', left: 2, top: 3, width: 12, height: 12, borderRadius: 6, backgroundColor: '#888888' },
  line: { position: 'absolute', left: 7, width: 2, backgroundColor: '#2A2A2A' },
  lineAbove: { top: 0, height: 3 },
  lineBelow: { top: 15, bottom: 0 },
  // Narrower than the column, so a date with a year wraps before it reaches the title.
  when: { marginLeft: 28, width: 90, marginRight: 6, fontSize: 13, fontWeight: '600', color: '#888888', lineHeight: 18 },
  text: { flex: 1, gap: 2 },
  undated: { marginLeft: 28 },
  title: { fontSize: 15, fontWeight: '600', color: '#FFFFFF', lineHeight: 18 },
  sub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  paused: { minHeight: 125, backgroundColor: '#1A1A1A', borderRadius: 18, padding: 16, gap: 8, justifyContent: 'center' },
  pausedTitle: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
});
