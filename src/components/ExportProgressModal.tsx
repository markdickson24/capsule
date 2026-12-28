import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Sheet from './capsule/Sheet';
import MainButton from './MainButton';
import { useTheme } from '../context/ThemeContext';
import { MAX_FONT_SCALE, TEXT_GREY } from '../lib/uiTokens';

export default function ExportProgressModal({
  visible, done, total, onCancel,
}: { visible: boolean; done: number; total: number; onCancel?: () => void }) {
  const { accentColor } = useTheme();
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <Sheet
      visible={visible}
      locked
      onClose={() => {}}
      // Its own header: the title row's close button would do nothing here.
      header={<Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">Preparing your download…</Text>}
    >
      {total > 0 ? (
        <>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${pct}%`, backgroundColor: accentColor }]} />
          </View>
          <Text style={styles.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>{done} of {total}</Text>
        </>
      ) : null}
      {onCancel ? (
        <MainButton label="Cancel" tone="secondary" onPress={onCancel} accessibilityLabel="Cancel export" />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
  track: { height: 4, borderRadius: 2, backgroundColor: '#2A2A2A', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 2 },
  sub: { color: TEXT_GREY, fontSize: 13, textAlign: 'center' },
});
