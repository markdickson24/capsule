import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { ChevronLeftIcon } from './OutlineIcons';

/** 52pt nav bar: back chevron, centred title, optional right-hand action. */
export default function ScreenHeader({ title, onBack, right }: {
  title: string;
  onBack: () => void;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.bar}>
      <View style={styles.side}>
        <TouchableOpacity
          style={styles.back}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <ChevronLeftIcon size={26} />
        </TouchableOpacity>
      </View>
      <Text style={styles.title} accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.4}>{title}</Text>
      <View style={[styles.side, styles.right]}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { minHeight: 52, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center' },
  // Equal sides keep the title centred whatever the action's width.
  side: { width: 84, flexDirection: 'row' },
  right: { justifyContent: 'flex-end' },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 17, fontWeight: '600', color: '#FFFFFF', textAlign: 'center' },
});
