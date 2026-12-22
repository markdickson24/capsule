import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, Dimensions, Easing, Modal, PanResponder, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { SPRING } from '../lib/motion';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { limitSheet, LimitAction, LimitSheetConfig } from '../lib/limitSheet';

const SCREEN_HEIGHT = Dimensions.get('window').height;

interface LimitSheetProps {
  config: LimitSheetConfig | null;
  onDismiss: () => void;
}

/**
 * Presentational smooth "you hit a limit" bottom sheet. Mounted once by
 * <LimitSheetHost> near the app root — see src/lib/limitSheet.ts for the
 * imperative show()/hide() API non-component code uses to trigger it.
 */
export function LimitSheet({ config, onDismiss }: LimitSheetProps) {
  const { accentColor, onAccentColor } = useTheme();
  // The Modal itself has to outlive `config` going null for a moment so the
  // slide-down close animation is visible instead of the sheet vanishing
  // instantly (Modal has no exit-transition hook of its own for `visible`).
  const [rendered, setRendered] = useState<LimitSheetConfig | null>(config);
  const [modalVisible, setModalVisible] = useState(!!config);
  const translateY = useRef(new Animated.Value(SCREEN_HEIGHT)).current;

  // Respect the OS "Reduce Motion" setting: snap instead of animate.
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then(v => { if (mounted) setReduceMotion(v); });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { mounted = false; sub.remove(); };
  }, []);

  // Travels its own height, not the screen's, or it crosses what you can see of
  // it in a few frames (same as capsule/Sheet.tsx). Always the native driver.
  const [travel, setTravel] = useState(SCREEN_HEIGHT);
  const rise = () => {
    if (reduceMotion) translateY.setValue(0);
    else Animated.spring(translateY, { toValue: 0, ...SPRING.morph, useNativeDriver: true }).start();
  };
  useEffect(() => {
    if (config) {
      setRendered(config);
      setModalVisible(true);
      if (modalVisible) rise(); // otherwise onShow starts it
    } else if (modalVisible) {
      if (reduceMotion) {
        setModalVisible(false);
      } else {
        Animated.timing(translateY, {
          toValue: travel,
          duration: 240,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }).start(({ finished }) => { if (finished) setModalVisible(false); });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  const backdropOpacity = translateY.interpolate({
    inputRange: [0, travel],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  // Swipe-down-to-dismiss — makes the drag handle a real affordance, not decoration.
  const panResponder = useRef(
    PanResponder.create({
      // Taken on touch down, or Modal claims the touch and this never sees the moves.
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && g.dy > Math.abs(g.dx),
      onPanResponderMove: (_, g) => { if (g.dy > 0) translateY.setValue(g.dy); },
      onPanResponderRelease: (_, g) => {
        if (g.dy > 100 || g.vy > 0.6) {
          onDismiss(); // the config→null effect animates it the rest of the way out
        } else {
          Animated.spring(translateY, { toValue: 0, ...SPRING.morph, useNativeDriver: true }).start();
        }
      },
    }),
  ).current;

  function fire(action: LimitAction) {
    // Dismiss FIRST, then run the action once the sheet is gone. If the action
    // presents a native modal (the RevenueCat paywall via presentPaywall),
    // presenting it while this RN <Modal> is still animating out glitches on
    // iOS ("attempt to present while presenting"/flicker) — the reported bug on
    // the video-length and recurring-group upgrade sheets. Deferring past the
    // ~240ms dismiss (instant under Reduce Motion) avoids the conflict; every
    // action tolerates the small delay.
    onDismiss();
    setTimeout(() => action.onPress(), reduceMotion ? 0 : 280);
  }

  return (
    <Modal visible={modalVisible} transparent animationType="none" onRequestClose={onDismiss} onShow={() => { translateY.setValue(travel); rise(); }}>
      {/* A Modal renders in its own native view hierarchy, unreachable by the
          root SafeAreaProvider — see CLAUDE.md "iOS / Web Layout Gotchas". */}
      <SafeAreaProvider>
        <View style={styles.wrap}>
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]}>
            <Pressable style={styles.backdrop} onPress={onDismiss} />
          </Animated.View>
          <Animated.View
            style={[styles.cardWrap, { transform: [{ translateY }] }]}
            onLayout={e => setTravel(e.nativeEvent.layout.height)}
            {...panResponder.panHandlers}
          >
            <SafeAreaView edges={['bottom']} style={styles.safeArea}>
              <View style={styles.card}>
                <View style={styles.handle} />
                {rendered?.icon ? (
                  <View style={styles.iconWrap}>
                    <Ionicons name={rendered.icon as any} size={30} color={accentColor} />
                  </View>
                ) : null}
                <Text style={styles.title}>{rendered?.title}</Text>
                <Text style={styles.message}>{rendered?.message}</Text>
                <View style={styles.actions}>
                  {rendered?.actions.map((action, i) => (
                    <Pressable
                      key={`${action.label}-${i}`}
                      style={({ pressed }) => [
                        styles.actionBtn,
                        action.style === 'primary' && { backgroundColor: accentColor },
                        action.style === 'secondary' && styles.actionBtnSecondary,
                        (!action.style || action.style === 'destructive') && styles.actionBtnGhost,
                        pressed && styles.actionBtnPressed,
                      ]}
                      onPress={() => fire(action)}
                      accessibilityRole="button"
                    >
                      <Text
                        style={[
                          styles.actionText,
                          action.style === 'primary' && styles.actionTextPrimary,
                          action.style === 'primary' && { color: onAccentColor },
                          action.style === 'destructive' && styles.actionTextDestructive,
                        ]}
                      >
                        {action.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            </SafeAreaView>
          </Animated.View>
        </View>
      </SafeAreaProvider>
    </Modal>
  );
}

/** Mounted once near the app root, adjacent to <ToastHost />. */
export function LimitSheetHost() {
  const [config, setConfig] = useState<LimitSheetConfig | null>(limitSheet.get());

  useEffect(() => limitSheet.subscribe(() => setConfig(limitSheet.get())), []);

  return <LimitSheet config={config} onDismiss={limitSheet.hide} />;
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  cardWrap: {
    backgroundColor: '#0A0A0A',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: 1,
    borderColor: '#2A2A2A',
    borderBottomWidth: 0,
    overflow: 'hidden',
  },
  safeArea: {
    backgroundColor: '#0A0A0A',
  },
  card: {
    padding: 24,
    alignItems: 'center',
    gap: 6,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#2A2A2A',
    marginBottom: 12,
  },
  iconWrap: {
    marginBottom: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  message: {
    fontSize: 14,
    color: '#888888',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 12,
  },
  actions: {
    width: '100%',
    gap: 10,
  },
  actionBtn: {
    width: '100%',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  actionBtnSecondary: {
    backgroundColor: '#1A1A1A',
  },
  actionBtnGhost: {
    backgroundColor: 'transparent',
  },
  actionBtnPressed: {
    opacity: 0.75,
  },
  actionText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  actionTextPrimary: {
    color: '#FFFFFF',
  },
  actionTextDestructive: {
    color: '#FF3B30',
  },
});
