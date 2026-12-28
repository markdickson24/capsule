import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { activeStop, stopLabel, zoomStops } from '../../lib/cameraControls';
import { hitSlopFor } from '../../lib/uiTokens';

export default function ZoomStops({ zoom, min, onChange }: { zoom: number; min: number; onChange: (z: number) => void }) {
  const { accentColor } = useTheme();
  const stops = zoomStops(min);
  const current = activeStop(zoom, stops);

  return (
    <View style={styles.row}>
      {stops.map(stop => {
        const active = stop === current;
        return (
          <TouchableOpacity
            key={stop}
            style={[styles.stop, active && styles.stopActive]}
            // 2pt between stops: any more sideways would overlap the neighbour.
            hitSlop={{ ...hitSlopFor(36), left: 1, right: 1 }}
            onPress={() => onChange(stop)}
            accessibilityRole="button"
            accessibilityLabel={`Zoom ${stop}×`}
            accessibilityState={{ selected: active }}
          >
            <Text
              style={[styles.label, active && { color: accentColor, fontWeight: '600' }]}
              numberOfLines={1}
              maxFontSizeMultiplier={1.15}
            >
              {stopLabel(stop, zoom, active)}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignSelf: 'center',
    gap: 2,
    padding: 4,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.32)',
  },
  stop: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  stopActive: { backgroundColor: 'rgba(255,255,255,0.22)' },
  label: { fontSize: 13, fontWeight: '500', color: 'rgba(255,255,255,0.85)' },
});
