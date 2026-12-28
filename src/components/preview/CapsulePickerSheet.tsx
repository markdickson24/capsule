import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Sheet from '../capsule/Sheet';
import { useAfterClose } from '../capsule/SheetAfterClose';
import PressableScale from '../PressableScale';
import CapsuleCover from '../CapsuleCover';
import MainButton from '../MainButton';
import { Check, PlusIcon } from '../capsule/CapsuleIcons';
import { useCapsuleCovers } from '../../hooks/useCapsuleCovers';
import { useTheme } from '../../context/ThemeContext';
import { haptics } from '../../lib/haptics';
import { capsuleSub, type Destination } from '../../lib/previewDestination';

export default function CapsulePickerSheet({ visible, capsules, counts, selected, newSub, onToggle, onNew, onClose }: {
  visible: boolean;
  capsules: Destination[];
  counts: Record<string, number>;
  selected: ReadonlySet<string>;
  newSub: string;
  onToggle: (id: string) => void;
  onNew: () => void;
  onClose: () => void;
}) {
  const { accentColor, onAccentColor } = useTheme();
  const covers = useCapsuleCovers(capsules);
  const { closeThen, flush } = useAfterClose(onClose);
  const now = Date.now();

  return (
    <Sheet visible={visible} onClose={onClose} onClosed={flush} title="Add to">
      <ScrollView style={styles.scroll}>
        {capsules.map(c => {
          const disabled = !!c.refusal;
          const checked = !disabled && selected.has(c.id);
          const sub = c.refusal ?? capsuleSub(c, counts[c.id], now);
          return (
            <PressableScale
              key={c.id}
              style={[styles.row, disabled && styles.refused]}
              disabled={disabled}
              scaleTo={0.98}
              haptic={false}
              onPress={() => { haptics.selection(); onToggle(c.id); }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked, disabled }}
              accessibilityLabel={`${c.title}, ${sub}`}
            >
              <CapsuleCover capsuleId={c.id} cover={covers[c.id]} style={styles.picture} />
              <View style={styles.text}>
                <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.3}>{c.title}</Text>
                <Text style={styles.sub} numberOfLines={1} maxFontSizeMultiplier={1.3}>{sub}</Text>
              </View>
              <View style={[styles.tick, checked ? { backgroundColor: accentColor } : styles.ring]}>
                {checked ? <Check size={16} color={onAccentColor} /> : null}
              </View>
            </PressableScale>
          );
        })}
        <PressableScale
          style={styles.row}
          scaleTo={0.98}
          onPress={() => closeThen(onNew)}
          accessibilityRole="button"
          accessibilityLabel={`New capsule, ${newSub}`}
        >
          <View style={[styles.picture, styles.plus]}><PlusIcon size={22} color="#FFFFFF" /></View>
          <View style={styles.text}>
            <Text style={styles.title} maxFontSizeMultiplier={1.3}>New capsule</Text>
            <Text style={styles.sub} numberOfLines={1} maxFontSizeMultiplier={1.3}>{newSub}</Text>
          </View>
        </PressableScale>
      </ScrollView>
      <MainButton label="Done" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 68 },
  picture: { width: 52, height: 52, borderRadius: 14 },
  plus: { backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center' },
  refused: { opacity: 0.4 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  sub: { fontSize: 13, fontWeight: '500', color: '#888888' },
  tick: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  ring: { borderWidth: 2, borderColor: '#888888' },
});
