import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PressableScale from '../PressableScale';
import { ChevronLeft, More, Qr } from '../capsule/CapsuleIcons';

/** Back, the group's code and •••, fixed over the list. A solid bar with the name fades in once `solid` does. */
export default function GroupTopBar({ name, solid, onBack, onCode, onMore }: {
  name?: string;
  /** 0 over the header, 1 once the name has scrolled under the buttons. */
  solid?: Animated.AnimatedInterpolation<number>;
  onBack: () => void;
  onCode?: () => void;
  onMore?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const top = insets.top + 4;
  const button = (label: string, Icon: typeof More, onPress: () => void, side: object) => (
    <PressableScale style={[styles.button, side, { top }]} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      {solid && <Animated.View style={[StyleSheet.absoluteFill, styles.solidButton, { opacity: solid }]} />}
      <Icon size={20} color="#FFFFFF" />
    </PressableScale>
  );
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {solid && (
        <Animated.View
          style={[styles.bar, { height: insets.top + 56, opacity: solid }]}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View style={[styles.title, { top }]}>
            <Animated.Text style={styles.titleText} numberOfLines={1} maxFontSizeMultiplier={1.2}>{name}</Animated.Text>
          </View>
        </Animated.View>
      )}
      {button('Back', ChevronLeft, onBack, styles.left)}
      {onCode && button('Group code', Qr, onCode, styles.code)}
      {onMore && button('More options', More, onMore, styles.right)}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 0, right: 0, top: 0, backgroundColor: '#0A0A0A' },
  title: { position: 'absolute', left: 120, right: 120, height: 44, alignItems: 'center', justifyContent: 'center' },
  titleText: { fontSize: 17, fontWeight: '600', color: '#FFFFFF' },
  button: {
    position: 'absolute', width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center', justifyContent: 'center',
  },
  left: { left: 16 },
  right: { right: 16 },
  code: { right: 68 },
  solidButton: { borderRadius: 22, backgroundColor: '#1A1A1A' },
});
