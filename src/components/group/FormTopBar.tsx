import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PressableScale from '../PressableScale';
import ScriptTitle, { SCRIPT_BAR } from '../brand/ScriptTitle';

/** The fixed bar of the group forms: a round button, the title and one action. */
export default function FormTopBar({ title, icon, label, onPress, right }: {
  title?: string;
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  right?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { height: insets.top + 56, paddingTop: insets.top + 4 }]}>
      <PressableScale style={styles.button} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
        {icon}
      </PressableScale>
      {title ? (
        <View style={[styles.title, { top: insets.top + 4 }]} pointerEvents="none">
          <ScriptTitle text={title} height={SCRIPT_BAR} />
        </View>
      ) : null}
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between',
    paddingHorizontal: 16, backgroundColor: '#0A0A0A',
  },
  button: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#1A1A1A', alignItems: 'center', justifyContent: 'center' },
  title: { position: 'absolute', left: 0, right: 0, height: 44, alignItems: 'center', justifyContent: 'center' },
});
