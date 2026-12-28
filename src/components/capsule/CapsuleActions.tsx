import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import { Camera, Lock, Play, Qr, Share, Trophy, UserPlus } from './CapsuleIcons';
import { springTo } from '../../lib/motion';
import type { MainAction } from '../../lib/capsuleScreen';

/** Springs its content in when `id` changes, not on mount. */
function Swap({ id, children }: { id: string; children: React.ReactNode }) {
  const first = useRef(id);
  const t = useMemo(() => new Animated.Value(id === first.current ? 1 : 0), [id]);
  useEffect(() => {
    first.current = '';
    springTo(t, 1, 'enter');
  }, [t]);
  return (
    <Animated.View
      style={[styles.swap, {
        opacity: t.interpolate({ inputRange: [0, 0.6], outputRange: [0, 1], extrapolate: 'clamp' }),
        transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
      }]}
    >
      {children}
    </Animated.View>
  );
}

const MAIN_ICONS = { camera: Camera, trophy: Trophy, lock: Lock, play: Play };

/** The white pill and its two round neighbours. */
export default function CapsuleActions({ action, second, onMain, onInvite, onSecond, mainRef, inviteRef, secondRef }: {
  action: MainAction;
  second: 'qr' | 'share';
  onMain: () => void;
  onInvite: () => void;
  onSecond: () => void;
  mainRef?: React.Ref<View>;
  inviteRef?: React.Ref<View>;
  secondRef?: React.Ref<View>;
}) {
  const Icon = MAIN_ICONS[action.icon];
  const Second = second === 'qr' ? Qr : Share;
  return (
    <View style={styles.row}>
      <PressableScale
        ref={mainRef}
        style={[styles.main, action.disabled && styles.disabled]}
        onPress={onMain}
        disabled={action.disabled}
        accessibilityRole="button"
        accessibilityLabel={action.detail ? `${action.label}, ${action.detail}` : action.label}
        accessibilityState={{ disabled: action.disabled }}
      >
        <Swap id={action.label}>
          <Icon size={action.icon === 'play' ? 18 : 20} color="#0A0A0A" strokeWidth={2} />
          <Text style={[styles.mainText, !!action.detail && styles.keepWhole]} numberOfLines={1} maxFontSizeMultiplier={1.3}>{action.label}</Text>
          {!!action.detail && <Text style={styles.detail} numberOfLines={1} maxFontSizeMultiplier={1.3}>{action.detail}</Text>}
        </Swap>
      </PressableScale>
      <PressableScale
        ref={inviteRef}
        style={styles.circle}
        scaleTo={0.9}
        onPress={onInvite}
        accessibilityRole="button"
        accessibilityLabel="Invite people"
      >
        <UserPlus size={20} color="#FFFFFF" strokeWidth={2} />
      </PressableScale>
      <PressableScale
        ref={secondRef}
        style={styles.circle}
        scaleTo={0.9}
        onPress={onSecond}
        accessibilityRole="button"
        accessibilityLabel={second === 'qr' ? 'Show QR code' : 'Share'}
      >
        <Swap id={second}>
          <Second size={20} color="#FFFFFF" strokeWidth={2} />
        </Swap>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10, paddingHorizontal: 16 },
  main: { flex: 1, height: 52, borderRadius: 26, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.5 },
  swap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mainText: { fontSize: 17, fontWeight: '700', color: '#0A0A0A' },
  // With a detail beside it, the detail gives way first.
  keepWhole: { flexShrink: 0 },
  detail: { flexShrink: 1, fontSize: 14, fontWeight: '500', color: '#6B6B6B' },
  circle: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#1A1A1A', alignItems: 'center', justifyContent: 'center' },
});
