import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import SkeletonBox from '../Skeleton';
import { Lock, PlusIcon } from '../capsule/CapsuleIcons';
import { ChevronDown } from '../PeopleIcons';
import { useTheme } from '../../context/ThemeContext';

/** Where the photo is going, on top of the photo. */
export default function DestinationPill({ title, sub, loading, badge, chevron, maxWidth, onPress, glass }: {
  title: string;
  sub: string;
  loading: boolean;
  /** 'none' when there is no capsule to lock it in. */
  badge: 'lock' | 'none' | 'muted';
  chevron: boolean;
  maxWidth: number;
  onPress: () => void;
  /** The camera's lighter, bordered style. */
  glass?: boolean;
}) {
  const { accentColor, onAccentColor } = useTheme();
  // The camera's Figma keeps 2pt strokes on these small icons.
  const stroke = glass ? 2 : undefined;
  if (loading) return <SkeletonBox width={Math.min(180, maxWidth)} height={glass ? 44 : 47} borderRadius={24} />;
  return (
    <PressableScale
      style={[styles.pill, glass && styles.glass, { maxWidth }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Choose capsules, ${title}`}
    >
      <View style={[styles.badge, { backgroundColor: badge === 'lock' ? accentColor : '#2A2A2A' }]}>
        {badge === 'none'
          ? <PlusIcon size={16} strokeWidth={stroke} color="#FFFFFF" />
          : <Lock size={16} strokeWidth={stroke} color={badge === 'lock' ? onAccentColor : '#FFFFFF'} />}
      </View>
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.2}>{title}</Text>
        {sub ? <Text style={[styles.sub, glass && styles.glassSub]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{sub}</Text> : null}
      </View>
      {chevron ? <ChevronDown size={16} strokeWidth={stroke} color={glass ? 'rgba(255,255,255,0.7)' : '#FFFFFF'} /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  pill: {
    height: 47, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.6)',
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 8, paddingRight: 14,
  },
  glass: {
    height: 44, backgroundColor: 'rgba(0,0,0,0.32)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', paddingLeft: 6, paddingRight: 12,
  },
  badge: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  text: { flexShrink: 1 },
  title: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  sub: { fontSize: 12, fontWeight: '500', color: 'rgba(255,255,255,0.75)' },
  glassSub: { fontWeight: '400' },
});
