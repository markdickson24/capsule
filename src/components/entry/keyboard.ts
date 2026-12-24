import { useEffect, useState } from 'react';
import { Dimensions, Keyboard, LayoutAnimation, Platform } from 'react-native';
import { reduceMotion } from '../../lib/motion';
import { keyboardOverlap } from '../../lib/keyboardOverlap';

/**
 * Animates the next commit's layout changes the way the keyboard moves. Call it
 * right before the setState that changes a sheet's height.
 */
export function animateSheet(duration = 250) {
  if (Platform.OS !== 'ios' || reduceMotion()) return;
  LayoutAnimation.configureNext({ duration, update: { type: 'keyboard' } });
}

export function listenKeyboard(onChange: (height: number, duration: number) => void): () => void {
  const subs = Platform.OS === 'ios'
    ? [Keyboard.addListener('keyboardWillChangeFrame', e => onChange(
        keyboardOverlap(Dimensions.get('window').height, e.endCoordinates.screenY), e.duration || 250,
      ))]
    : [
        Keyboard.addListener('keyboardDidShow', e => onChange(e.endCoordinates?.height ?? 0, 250)),
        Keyboard.addListener('keyboardDidHide', () => onChange(0, 250)),
      ];
  return () => subs.forEach(s => s.remove());
}

export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => listenKeyboard((h, duration) => { animateSheet(duration); setHeight(h); }), []);
  return height;
}
