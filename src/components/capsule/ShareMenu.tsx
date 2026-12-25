import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { haptics } from '../../lib/haptics';
import { EASE_OUT, reduceMotion, springTo } from '../../lib/motion';
import { shareMenuTops } from '../../lib/capsulePeople';
import PressableScale from '../PressableScale';
import { Close, Download, ImageIcon, Share } from './CapsuleIcons';

const ITEM = 50;

/**
 * Fans out of the screen's share button, which it redraws in place as an ×.
 * The chosen action runs after the Modal is gone, so the iOS share sheet can
 * present.
 */
export default function ShareMenu({ visible, onClose, anchor, onShareStory, onShareLink, onExport }: {
  visible: boolean;
  onClose: () => void;
  /** Window coords of the share button. */
  anchor: { x: number; y: number; width: number; height: number } | null;
  /** Absent hides the item. */
  onShareStory?: () => void;
  onShareLink: () => void;
  /** Absent hides the item. */
  onExport?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { accentColor, onAccentColor } = useTheme();
  const items = [
    ...(onShareStory ? [{ label: 'Share to story', Icon: ImageIcon, run: onShareStory }] : []),
    { label: 'Share link', Icon: Share, run: onShareLink },
    ...(onExport ? [{ label: 'Export as zip', Icon: Download, run: onExport }] : []),
  ];
  const fade = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const pops = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const closing = useRef(false);
  const pending = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const open = visible && !!anchor;
  const [mounted, setMounted] = useState(open);
  if (open && !mounted && !closing.current) setMounted(true);

  function flush() {
    if (timer.current) clearTimeout(timer.current);
    const run = pending.current;
    pending.current = null;
    closing.current = false;
    run?.();
  }

  useEffect(() => {
    if (!open) {
      // Closed by the screen rather than from in here.
      if (!closing.current) setMounted(false);
      return;
    }
    closing.current = false;
    setMounted(true);
    [fade, spin, ...pops].forEach(v => v.setValue(0));
    Animated.timing(fade, { toValue: 1, duration: reduceMotion() ? 0 : 180, easing: EASE_OUT, useNativeDriver: true }).start();
    springTo(spin, 1, 'bounce');
    pops.forEach((v, i) => springTo(v, 1, 'enter', 30 + i * 45));
  }, [open]);

  function close(then?: () => void) {
    if (closing.current) return;
    closing.current = true;
    const out = { toValue: 0, duration: reduceMotion() ? 0 : 150, easing: EASE_OUT, useNativeDriver: true };
    Animated.parallel([fade, spin, ...pops].map(v => Animated.timing(v, out))).start(() => {
      pending.current = then ?? null;
      setMounted(false);
      onClose();
      // iOS flushes from onDismiss; the timer is the only signal elsewhere.
      timer.current = setTimeout(flush, Platform.OS === 'ios' ? 600 : 50);
    });
  }

  if (!anchor) return null;
  const tops = shareMenuTops(anchor, items.length, height - insets.bottom - 8);
  const centerX = anchor.x + anchor.width / 2;
  const centerY = anchor.y + anchor.height / 2;

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={() => close()} onDismiss={flush} statusBarTranslucent>
      <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: fade }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => close()} accessibilityRole="button" accessibilityLabel="Close menu" />
        </Animated.View>
        {items.map(({ label, Icon, run }, i) => {
          const t = pops[i];
          return (
            <Animated.View
              key={label}
              style={[styles.item, {
                top: tops[i],
                right: width - centerX - ITEM / 2,
                opacity: t.interpolate({ inputRange: [0, 0.5], outputRange: [0, 1], extrapolate: 'clamp' }),
                transform: [
                  // From behind the button.
                  { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [centerY - (tops[i] + ITEM / 2), 0] }) },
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
                  <Icon size={20} color={onAccentColor} />
                </View>
              </PressableScale>
            </Animated.View>
          );
        })}
        {/* Last, so it covers the items as they emerge: a double tap closes. */}
        <PressableScale
          style={[styles.button, {
            top: anchor.y, left: anchor.x, width: anchor.width, height: anchor.height, borderRadius: anchor.height / 2,
          }]}
          scaleTo={0.85}
          onPress={() => close()}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Animated.View style={[styles.glyph, {
            opacity: spin.interpolate({ inputRange: [0, 1], outputRange: [1, 0], extrapolate: 'clamp' }),
            transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] }) }],
          }]}>
            <Share size={20} />
          </Animated.View>
          <Animated.View style={[styles.glyph, {
            opacity: spin.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
            transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['-90deg', '0deg'] }) }],
          }]}>
            <Close size={20} />
          </Animated.View>
        </PressableScale>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(10,10,10,0.9)' },
  button: { position: 'absolute', backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center' },
  glyph: { position: 'absolute' },
  item: { position: 'absolute', transformOrigin: 'right center' },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  label: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  circle: { width: ITEM, height: ITEM, borderRadius: ITEM / 2, alignItems: 'center', justifyContent: 'center' },
});
