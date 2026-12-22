import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Keeps a tab's content clear of the status bar. Not SafeAreaView: that one
 * re-measures when the page steps back behind an opening capsule (CapsuleMorph),
 * and everything on it jumped up 30pt and down again.
 */
export default function TabSafeArea({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  const { top, left, right } = useSafeAreaInsets();
  return <View style={[style, { paddingTop: top, paddingLeft: left, paddingRight: right }]}>{children}</View>;
}
