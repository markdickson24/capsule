import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { reduceMotion, springTo } from '../lib/motion';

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

  useEffect(() => {
    if (focused) springTo(t, 1, 'settle');
    // Reset while hidden: doing it on focus would show the finished screen first.
    else if (!reduceMotion()) t.setValue(0);
  }, [focused]);

  const offset = t.interpolate({
    inputRange: [0, 1],
    outputRange: [rises ? 48 : trail.previous < index ? 28 : -28, 0],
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
