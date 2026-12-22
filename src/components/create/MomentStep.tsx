import React, { useEffect, useRef } from 'react';
import { Animated, ScrollView, StyleSheet, Text, View } from 'react-native';
import PressableScale from '../PressableScale';
import { useTheme } from '../../context/ThemeContext';
import { springTo, useEntrance } from '../../lib/motion';
import { haptics } from '../../lib/haptics';
import { MOMENTS } from '../../lib/createFlow';
import type { OccasionKey } from '../../lib/awardPool';
import { ChevronRight, Close } from '../capsule/CapsuleIcons';
import { Users } from '../home/HomeIcons';
import { MOMENT_STYLE, Tick } from './CreateIcons';
import type { CreateDraft, NodeRef } from './types';

export default function MomentStep({ value, onChange, group, onGroupPress, onClearGroup, cardRef, lifted = false }: {
  value: OccasionKey;
  onChange: (occasion: OccasionKey) => void;
  group: CreateDraft['group'];
  onGroupPress: () => void;
  onClearGroup: () => void;
  cardRef: (key: OccasionKey) => NodeRef;
  /** The selected card's copy is moving to the next step: hide the card itself. */
  lifted?: boolean;
}) {
  const heading = useEntrance(0, { scale: 1 });
  const groupRow = useEntrance(MOMENTS.length + 1);
  const groupName = group ? group.name || 'Your group' : null;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Animated.View style={[styles.heading, heading]}>
        <Text style={styles.title} maxFontSizeMultiplier={1.3} accessibilityRole="header">What are you capturing?</Text>
        <Text style={styles.subtitle} maxFontSizeMultiplier={1.3}>It sets a starting date and the awards.</Text>
      </Animated.View>

      <View style={styles.grid} accessibilityRole="radiogroup">
        {[0, 2, 4].map(start => (
          <View key={start} style={styles.row}>
            {MOMENTS.slice(start, start + 2).map((m, i) => (
              <MomentCard
                key={m.key}
                index={start + i + 1}
                moment={m}
                selected={m.key === value}
                onPress={() => { if (m.key !== value) onChange(m.key); }}
                nodeRef={cardRef(m.key)}
                hidden={lifted && m.key === value}
              />
            ))}
          </View>
        ))}
      </View>

      <Animated.View style={[styles.group, groupRow]}>
        <PressableScale
          style={styles.groupMain}
          scaleTo={0.98}
          onPress={onGroupPress}
          accessibilityRole="button"
          accessibilityLabel={`${groupName ?? 'Start from a group'}, Members join automatically`}
        >
          <Users size={20} color="#FFFFFF" />
          <View style={styles.groupText}>
            <Text style={styles.groupTitle} numberOfLines={1} maxFontSizeMultiplier={1.3}>{groupName ?? 'Start from a group'}</Text>
            <Text style={styles.hint} maxFontSizeMultiplier={1.3}>Members join automatically</Text>
          </View>
          {group ? null : <ChevronRight size={18} color="#888888" strokeWidth={2} />}
        </PressableScale>
        {group ? (
          <PressableScale
            style={styles.clear}
            scaleTo={0.85}
            onPress={onClearGroup}
            accessibilityRole="button"
            accessibilityLabel="Remove group"
          >
            <Close size={18} color="#888888" strokeWidth={2} />
          </PressableScale>
        ) : null}
      </Animated.View>
    </ScrollView>
  );
}

export function MomentCard({ index, moment, selected, onPress, nodeRef, hidden = false, still = false }: {
  index: number;
  moment: (typeof MOMENTS)[number];
  selected: boolean;
  onPress: () => void;
  nodeRef?: NodeRef;
  hidden?: boolean;
  /** Already in place, for the copy a transition draws. */
  still?: boolean;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const entrance = useEntrance(index, { enabled: !still });
  const on = useRef(new Animated.Value(selected ? 1 : 0)).current;
  useEffect(() => { springTo(on, selected ? 1 : 0, selected ? 'bounce' : 'press'); }, [on, selected]);
  const fade = on.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' });
  const { Icon, color, tint } = MOMENT_STYLE[moment.key];

  return (
    <Animated.View style={[styles.cell, entrance]}>
      {/* Its own view: the entrance drives the outer one's opacity natively. */}
      <View style={[styles.body, hidden && styles.hidden]}>
      <PressableScale
        ref={nodeRef}
        style={styles.card}
        haptic={false}
        onPress={() => { haptics.selection(); onPress(); }}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={`${moment.label}, ${moment.hint}`}
      >
        <View style={styles.cardTop}>
          <View style={[styles.tile, { backgroundColor: tint }]}>
            <Icon size={20} color={color} />
          </View>
          <Animated.View
            style={[styles.check, { backgroundColor: accentColor, opacity: fade, transform: [{ scale: on }] }]}
          >
            <Tick size={14} color={onAccentColor} />
          </Animated.View>
        </View>
        <View style={styles.cardText}>
          <Text style={styles.label} maxFontSizeMultiplier={1.3}>{moment.label}</Text>
          <Text style={styles.hint} maxFontSizeMultiplier={1.3}>{moment.hint}</Text>
        </View>
        {/* A border can't animate natively, so the accent one fades in over the grey. */}
        <Animated.View pointerEvents="none" style={[styles.ring, { borderColor: accentColor, opacity: fade }]} />
      </PressableScale>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  // The bottom room clears the shell's button bar, which lies over the list.
  content: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 130, gap: 18 },
  heading: { gap: 6 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.56, color: '#FFFFFF' },
  subtitle: { fontSize: 15, lineHeight: 18, color: '#888888' },
  grid: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  cell: { flex: 1, minWidth: 0 },
  body: { flexGrow: 1 },
  hidden: { opacity: 0 },
  card: {
    flexGrow: 1, gap: 12, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 16,
    borderRadius: 18, borderWidth: 1, borderColor: '#2A2A2A', backgroundColor: '#1A1A1A',
  },
  // Out past the grey border, so the card's size never changes with selection.
  ring: { position: 'absolute', top: -1, right: -1, bottom: -1, left: -1, borderRadius: 18, borderWidth: 2 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  check: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cardText: { gap: 3 },
  label: { fontSize: 17, lineHeight: 21, fontWeight: '700', color: '#FFFFFF' },
  hint: { fontSize: 13, lineHeight: 16, fontWeight: '500', color: '#888888' },
  group: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#2A2A2A', borderRadius: 16 },
  groupMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  groupText: { flex: 1, gap: 2 },
  groupTitle: { fontSize: 16, lineHeight: 19, fontWeight: '600', color: '#FFFFFF' },
  clear: { width: 44, height: 44, marginRight: 4, alignItems: 'center', justifyContent: 'center' },
});
