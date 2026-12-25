import React from 'react';
import { StyleProp, Text, View, ViewStyle, useWindowDimensions } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import { SCRIPT_HEIGHT, SCRIPT_STROKE, layoutScript } from '../../lib/scriptLetters';

/** Heights of the letter line: a title on its own, and one centred in a bar. */
export const SCRIPT_LARGE = 39;
export const SCRIPT_BAR = 29;

/**
 * A screen title in the logo's handwriting. For fixed titles only, never names
 * people type. Shrinks to fit inside a row.
 */
export default function ScriptTitle({ text, height = SCRIPT_LARGE, style }: {
  text: string;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  // Follows the text size setting, as far as the headers have room for.
  const { fontScale } = useWindowDimensions();
  const h = height * Math.min(1.2, Math.max(1, fontScale));
  const laid = layoutScript(text);
  if (!laid) {
    return (
      <Text
        style={{ flexShrink: 1, fontSize: height * 0.7, fontWeight: '800', color: '#FFFFFF' }}
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
        accessibilityRole="header"
      >
        {text}
      </Text>
    );
  }
  return (
    <View
      // Tails hang low, so centring the box would leave the letters looking high.
      style={[{ width: (laid.width * h) / SCRIPT_HEIGHT, height: h, flexShrink: 1, transform: [{ translateY: h * 0.08 }] }, style]}
      accessible
      accessibilityRole="header"
      accessibilityLabel={text}
    >
      <Svg width="100%" height="100%" viewBox={`${laid.left} 0 ${laid.width} ${SCRIPT_HEIGHT}`}>
        {laid.strokes.map((s, i) => (
          <G key={i} x={s.x}>
            <Path d={s.d} fill="none" stroke="#FFFFFF" strokeWidth={SCRIPT_STROKE} strokeLinecap="round" strokeLinejoin="round" />
          </G>
        ))}
      </Svg>
    </View>
  );
}
