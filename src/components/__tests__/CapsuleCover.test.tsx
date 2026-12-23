import React from 'react';
import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import CapsuleCover from '../CapsuleCover';
import { paletteFor } from '../../lib/homeCapsules';

// Native views: stand-ins that keep the props and can be found.
jest.mock('expo-image', () => {
  const { View } = require('react-native');
  return { Image: (props: any) => <View testID="cover-image" {...props} /> };
});
jest.mock('expo-linear-gradient', () => {
  const { View } = require('react-native');
  return { LinearGradient: (props: any) => <View testID="cover-gradient" {...props} /> };
});

const a = { url: 'https://signed/a', cacheKey: 'a' };
const b = { url: 'https://signed/b', cacheKey: 'b' };
const tile = (cover: typeof a | null, scrim = true) => (
  <CapsuleCover capsuleId="c1" cover={cover} scrim={scrim}><Text>glyph</Text></CapsuleCover>
);

describe('CapsuleCover', () => {
  it('shows the gradient, and no image or scrim, without a cover', async () => {
    await render(tile(null));
    expect(screen.getByTestId('cover-gradient').props.colors).toEqual(paletteFor('c1').tile);
    expect(screen.queryByTestId('cover-image')).toBeNull();
    expect(screen.queryByTestId('capsule-cover-scrim')).toBeNull();
    expect(screen.getByText('glyph')).toBeTruthy();
  });

  it('shows the image, with the scrim only when asked', async () => {
    await render(tile(a));
    expect(screen.getByTestId('cover-image').props.source).toEqual({ uri: a.url, cacheKey: 'a' });
    expect(screen.getByTestId('capsule-cover-scrim')).toBeTruthy();
    await screen.rerender(tile(a, false));
    expect(screen.getByTestId('cover-image')).toBeTruthy();
    expect(screen.queryByTestId('capsule-cover-scrim')).toBeNull();
  });

  it('falls back to the gradient on a load error, and tries a new cover', async () => {
    await render(tile(a));
    await fireEvent(screen.getByTestId('cover-image'), 'error');
    expect(screen.queryByTestId('cover-image')).toBeNull();
    expect(screen.queryByTestId('capsule-cover-scrim')).toBeNull();
    expect(screen.getByTestId('cover-gradient')).toBeTruthy();

    await screen.rerender(tile(b));
    expect(screen.getByTestId('cover-image').props.source.uri).toBe(b.url);
    expect(screen.getByTestId('capsule-cover-scrim')).toBeTruthy();
  });
});
