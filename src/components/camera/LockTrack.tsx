import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ChevronRight, Lock } from '../capsule/CapsuleIcons';
import { LockOpen } from '../PeopleIcons';

/** The slide-to-lock affordance beside the shutter while recording. */
export default function LockTrack({ armed, locked }: { armed: boolean; locked: boolean }) {
  const { accentColor, onAccentColor } = useTheme();
  const label = locked
    ? 'Recording locked'
    : armed ? 'Slide to lock — release to lock recording' : 'Slide shutter right to record hands-free';

  return (
    <View style={[styles.box, !locked && styles.track]} accessible accessibilityLabel={label}>
      {locked ? (
        <View style={[styles.lockedCircle, { backgroundColor: accentColor }]}>
          <Lock size={20} strokeWidth={2} color={onAccentColor} />
        </View>
      ) : (
        <>
          <View style={styles.chevrons}>
            {[0.3, 0.55, 0.85].map((opacity, i) => (
              <View key={opacity} style={i < 2 && styles.overlap}>
                <ChevronRight size={16} strokeWidth={2} color={`rgba(255,255,255,${opacity})`} />
              </View>
            ))}
          </View>
          <View style={[styles.target, armed && { backgroundColor: accentColor }]}>
            {armed ? <Lock size={18} strokeWidth={2} color={onAccentColor} /> : <LockOpen size={18} strokeWidth={2} />}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // The same box in every state, so the row around it never moves.
  box: { width: 120, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  track: {
    justifyContent: 'space-between',
    paddingLeft: 10,
    paddingRight: 4,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(0,0,0,0.32)',
  },
  chevrons: { flexDirection: 'row' },
  overlap: { marginRight: -6 },
  target: {
    width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  lockedCircle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
