import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import { APP_ICON, BRAND_CORAL, MARK, WORDMARK, WORDMARK_PLURAL } from '../../lib/brandPaths';

const ROUND = { strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;

/** The script C on its own. Decorative: label the control that holds it. */
export function CapsuleMark({
  size,
  color = '#FFFFFF',
  style,
}: {
  size: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[{ width: size, height: size }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={size} height={size} viewBox={MARK.viewBox}>
        <Path d={MARK.path} stroke={color} strokeWidth={size <= 24 ? MARK.smallStroke : MARK.stroke} {...ROUND} />
      </Svg>
    </View>
  );
}

/** "Capsule" in the script. Thin below about 110 wide: use the mark there. */
export function CapsuleWordmark({
  width,
  color = '#FFFFFF',
  style,
}: {
  width: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const height = (width * WORDMARK.height) / WORDMARK.width;
  return (
    <View
      style={[{ width, height }, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Capsule"
    >
      <Svg width={width} height={height} viewBox={WORDMARK.viewBox}>
        {WORDMARK.paths.map(d => (
          <Path key={d} d={d} stroke={color} strokeWidth={WORDMARK.stroke} {...ROUND} />
        ))}
      </Svg>
    </View>
  );
}

/** "Capsules" in the script: the Home title. */
export function CapsulesTitle({ width, color = '#FFFFFF', style }: {
  width: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const height = (width * WORDMARK.height) / WORDMARK_PLURAL.width;
  return (
    <View style={[{ width, height }, style]} accessible accessibilityRole="header" accessibilityLabel="Capsules">
      <Svg width={width} height={height} viewBox={WORDMARK_PLURAL.viewBox}>
        {WORDMARK.paths.map(d => (
          <Path key={d} d={d} stroke={color} strokeWidth={WORDMARK.stroke} {...ROUND} />
        ))}
        <G x={WORDMARK_PLURAL.sOffset}>
          <Path d={WORDMARK_PLURAL.s} stroke={color} strokeWidth={WORDMARK.stroke} {...ROUND} />
        </G>
      </Svg>
    </View>
  );
}

/** The home screen icon: a white C on a coral tile. */
export function CapsuleAppIcon({ size }: { size: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.225,
        borderCurve: 'continuous',
        backgroundColor: BRAND_CORAL,
        overflow: 'hidden',
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={size} height={size} viewBox={APP_ICON.viewBox}>
        <Path d={APP_ICON.path} stroke="#FFFFFF" strokeWidth={APP_ICON.stroke} {...ROUND} />
      </Svg>
    </View>
  );
}
