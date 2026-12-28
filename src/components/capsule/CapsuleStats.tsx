import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import RollingText from '../RollingText';
import { ChevronRight } from './CapsuleIcons';
import { statLabel } from '../../lib/capsuleScreen';

type Name = 'memories' | 'people' | 'awards';

function Stat({ name, value, onPress, chevron, innerRef }: {
  name: Name;
  value: number | null;
  onPress?: () => void;
  chevron?: boolean;
  innerRef?: React.Ref<View>;
}) {
  const label = value === null ? name : statLabel(name, value);
  const body = (
    <>
      <View style={styles.number}>
        <RollingText text={value === null ? '–' : String(value)} style={styles.value} distance={16} maxFontSizeMultiplier={1.3} />
        {chevron ? <ChevronRight size={16} color="#FFFFFF" strokeWidth={2} /> : null}
      </View>
      <Text style={styles.label} maxFontSizeMultiplier={1.3}>{label}</Text>
    </>
  );
  if (!onPress) {
    return (
      <View ref={innerRef} collapsable={false} style={styles.stat} accessible accessibilityLabel={`${value ?? ''} ${label}`}>
        {body}
      </View>
    );
  }
  return (
    <PressableScale
      ref={innerRef}
      style={styles.stat}
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`${value ?? ''} ${label}`}
    >
      {body}
    </PressableScale>
  );
}

export default function CapsuleStats({ memories, people, awards, onPeople, onAwards, awardsRef }: {
  memories: number;
  people: number;
  awards: number | null;
  onPeople: () => void;
  onAwards?: () => void;
  awardsRef?: React.Ref<View>;
}) {
  return (
    <View style={styles.row}>
      <Stat name="memories" value={memories} />
      <Stat name="people" value={people} onPress={onPeople} chevron />
      <Stat name="awards" value={awards} onPress={onAwards} chevron={!!onAwards} innerRef={awardsRef} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 36 },
  stat: { alignItems: 'center', gap: 2, minWidth: 56 },
  number: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  value: { fontSize: 22, fontWeight: '800', color: '#FFFFFF' },
  label: { fontSize: 12, fontWeight: '500', color: 'rgba(255,255,255,0.65)' },
});
