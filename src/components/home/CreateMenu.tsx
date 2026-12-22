import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { haptics } from '../../lib/haptics';
import { EASE_OUT, reduceMotion, springTo } from '../../lib/motion';
import PressableScale from '../PressableScale';
import { Lock, Plus, Qr, Users } from './HomeIcons';

const PLUS = 38;
const ITEM = 50;
const GAP = 14;

/**
 * Fans out of the header's + button, which it redraws in place and spins into
 * an ×. The position mirrors HomeHeader's fixed layout.
 */
export default function CreateMenu({ visible, onClose, onCapsule, onGroup, onScan }: {
  visible: boolean;
  onClose: () => void;
  onCapsule: () => void;
  onGroup: () => void;
  onScan: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { accentColor, onAccentColor } = useTheme();
  const items = [
    { label: 'New capsule', Icon: Lock, run: onCapsule },
    { label: 'New group', Icon: Users, run: onGroup },
    { label: 'Scan QR code', Icon: Qr, run: onScan },
  ];
  const fade = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const pops = useRef(items.map(() => new Animated.Value(0))).current;
  const closing = useRef(false);
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    if (!visible) return;
    closing.current = false;
    [fade, spin, ...pops].forEach(v => v.setValue(0));
    Animated.timing(fade, { toValue: 1, duration: reduceMotion() ? 0 : 180, easing: EASE_OUT, useNativeDriver: true }).start();
    springTo(spin, 1, 'bounce');
    pops.forEach((v, i) => springTo(v, 1, 'enter', 30 + i * 45));
  }, [visible]);

  function close(then?: () => void) {
    if (closing.current) return;
    closing.current = true;
    const out = { toValue: 0, duration: reduceMotion() ? 0 : 150, easing: EASE_OUT, useNativeDriver: true };
    Animated.parallel([fade, spin, ...pops].map(v => Animated.timing(v, out))).start(() => {
      setMounted(false);
      onClose();
      then?.();
    });
  }

  const top = insets.top + 3;
  const left = width - insets.right - 16 - PLUS - 10 - PLUS;
  const itemRight = width - (left + PLUS / 2 + ITEM / 2);

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={() => close()} statusBarTranslucent>
      <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: fade }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityRole="button" accessibilityLabel="Close menu" />
        </Animated.View>
        {items.map(({ label, Icon, run }, i) => {
          const t = pops[i];
          const y = top + PLUS + GAP + i * (ITEM + GAP);
          return (
            <Animated.View
              key={label}
              style={[styles.item, {
                top: y,
                right: itemRight,
                opacity: t.interpolate({ inputRange: [0, 0.5], outputRange: [0, 1], extrapolate: 'clamp' }),
                transform: [
                  // From behind the + button.
                  { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [top + PLUS / 2 - (y + ITEM / 2), 0] }) },
                  { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) },
                ],
              }]}
            >
              <PressableScale
                style={styles.itemRow}
                scaleTo={0.92}
                haptic={false}
                onPress={() => { haptics.medium(); close(run); }}
                accessibilityRole="button"
                accessibilityLabel={label}
              >
                <Text style={styles.label} maxFontSizeMultiplier={1.3}>{label}</Text>
                <View style={[styles.circle, { backgroundColor: accentColor }]}>
                  <Icon size={20} color={onAccentColor} strokeWidth={2.2} />
                </View>
              </PressableScale>
            </Animated.View>
          );
        })}
        {/* Last, so it covers the items as they emerge: a double tap on + must
            close the menu, not hit one of them. */}
        <PressableScale
          style={[styles.plus, { top, left }]}
          scaleTo={0.85}
          onPress={() => close()}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Animated.View style={{ transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '135deg'] }) }] }}>
            <Plus size={18} />
          </Animated.View>
        </PressableScale>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(10,10,10,0.9)' },
  plus: {
    position: 'absolute', width: PLUS, height: PLUS, borderRadius: PLUS / 2,
    backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center',
  },
  item: { position: 'absolute', transformOrigin: 'right center' },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  label: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  circle: { width: ITEM, height: ITEM, borderRadius: ITEM / 2, alignItems: 'center', justifyContent: 'center' },
});
