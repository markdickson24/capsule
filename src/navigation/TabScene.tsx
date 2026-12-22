import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { EASE_OUT, reduceMotion } from '../lib/motion';

/** Which tab we're on and which we came from. One per tab navigator. */
export type TabTrail = { current: number; previous: number };

/**
 * Settles a tab into place when it's selected: Create rises, the rest move a
 * little from the side their tab is on. It never fades: a see-through screen
 * shows the navigator's background, which reads as a flash.
 */
export default function TabScene({ focused, index, rises, trail, children }: {
  focused: boolean;
  index: number;
  rises: boolean;
  trail: TabTrail;
  children: React.ReactNode;
}) {
  // The tab the app starts on has its own entrance.
  const t = useRef(new Animated.Value(reduceMotion() || trail.current === index ? 1 : 0)).current;
  if (focused && trail.current !== index) {
    trail.previous = trail.current;
    trail.current = index;
  }

  // Starts in the commit that shows the screen, and at full speed. A passive
  // effect or a spring's slow start leaves it sitting off to one side first.
  useLayoutEffect(() => {
    if (focused) Animated.timing(t, { toValue: 1, duration: 260, easing: EASE_OUT, useNativeDriver: true }).start();
  }, [focused]);
  // Reset for next time. On focus it would show the finished screen first, and
  // right on blur the screen can still be showing, so it would jump sideways.
  useEffect(() => {
    if (focused || reduceMotion()) return;
    const id = setTimeout(() => t.setValue(0), 250);
    return () => clearTimeout(id);
  }, [focused]);

  const offset = t.interpolate({
    inputRange: [0, 1],
    // Within the 16pt screen margin, so no content is cut off at the edge.
    outputRange: [rises ? 28 : trail.previous < index ? 14 : -14, 0],
  });
  return (
    <View style={styles.fill}>
      <Animated.View style={[styles.fill, { transform: [rises ? { translateY: offset } : { translateX: offset }] }]}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#0A0A0A', overflow: 'hidden' },
});
