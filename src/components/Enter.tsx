import React, { useEffect, useRef } from 'react';
import { Animated, ViewProps } from 'react-native';
import { EASE_OUT, reduceMotion } from '../lib/motion';

/** Settles its content into place once, on mount. `enabled` is read only then. */
export default function Enter({ enabled = true, style, ...rest }: ViewProps & { enabled?: boolean }) {
  const t = useRef(new Animated.Value(enabled && !reduceMotion() ? 0 : 1)).current;
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 340, easing: EASE_OUT, useNativeDriver: true }).start();
  }, []);
  return (
    <Animated.View
      {...rest}
      style={[style, { opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }]}
    />
  );
}

/**
 * Loading placeholders that only show if loading drags on. Without the wait, a
 * fast load flashes them for a few frames between the opening and the content.
 */
export function Late({ after, style, ...rest }: ViewProps & { after: number }) {
  const t = useRef(new Animated.Value(after > 0 ? 0 : 1)).current;
  useEffect(() => {
    Animated.timing(t, { toValue: 1, delay: after, duration: 200, useNativeDriver: true }).start();
  }, []);
  return <Animated.View {...rest} style={[style, { opacity: t }]} />;
}
