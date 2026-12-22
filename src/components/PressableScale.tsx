import React from 'react';
import { Animated, Pressable, PressableProps, StyleProp, ViewStyle } from 'react-native';
import { haptics } from '../lib/haptics';
import { usePressScale } from '../lib/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, 'style' | 'onPressIn' | 'onPressOut'> & {
  style?: StyleProp<ViewStyle>;
  /** Size while held. Small targets need a lower value to read as a squash. */
  scaleTo?: number;
  /** Off when the handler already plays its own haptic. */
  haptic?: boolean;
  /** Its opacity, for a capsule card that hides while its copy flies (MorphOrigin). */
  shown?: Animated.Value;
};

/** Drop-in for TouchableOpacity: squashes on touch, springs back on release. */
const PressableScale = React.forwardRef<any, Props>(function PressableScale(
  { style, scaleTo = 0.96, haptic = true, shown, onPress, ...rest }, ref,
) {
  const { scale, onPressIn, onPressOut } = usePressScale(scaleTo);
  return (
    <AnimatedPressable
      ref={ref}
      {...rest}
      onPress={onPress && (e => { if (haptic) haptics.light(); onPress(e); })}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[style, shown && { opacity: shown }, { transform: [{ scale }] }]}
    />
  );
});

export default PressableScale;
