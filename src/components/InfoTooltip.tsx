import React, { useState } from 'react';
import { Text, TouchableOpacity, StyleSheet } from 'react-native';
import Sheet from './capsule/Sheet';
import MainButton from './MainButton';
import { icon } from './home/HomeIcons';
import { MAX_FONT_SCALE, TEXT_GREY } from '../lib/uiTokens';

const Info = icon(24, 2, ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z', 'M12 11V16M12 8V8.01']);

type Props = {
  title: string;
  body: string;
  size?: number;
  color?: string;
};

export default function InfoTooltip({ title, body, size = 17, color = TEXT_GREY }: Props) {
  const [visible, setVisible] = useState(false);

  return (
    <>
      <TouchableOpacity
        onPress={() => setVisible(true)}
        hitSlop={10}
        activeOpacity={0.6}
        style={styles.trigger}
        accessibilityRole="button"
        accessibilityLabel={`About ${title}`}
      >
        <Info size={size} color={color} />
      </TouchableOpacity>

      <Sheet visible={visible} onClose={() => setVisible(false)} title={title}>
        <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>{body}</Text>
        <MainButton label="Got it" onPress={() => setVisible(false)} />
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  body: { fontSize: 15, color: TEXT_GREY, lineHeight: 21 },
});
