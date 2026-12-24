import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import ZoomStops from '../ZoomStops';

const labels = () => screen.getAllByRole('button').map(b => b.props.accessibilityLabel);

describe('ZoomStops', () => {
  it('offers every stop on a phone with an ultra-wide lens, and reports the press', async () => {
    const onChange = jest.fn();
    await render(<ZoomStops zoom={1} min={0.5} onChange={onChange} />);
    expect(labels()).toEqual(['Zoom 0.5×', 'Zoom 1×', 'Zoom 2×', 'Zoom 5×']);
    expect(screen.getByLabelText('Zoom 1×').props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(screen.getByLabelText('Zoom 2×'));
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it('hides 0.5× without that lens', async () => {
    await render(<ZoomStops zoom={1} min={1} onChange={jest.fn()} />);
    expect(screen.queryByLabelText('Zoom 0.5×')).toBeNull();
  });

  it('reads the real zoom between stops', async () => {
    await render(<ZoomStops zoom={1.4} min={0.5} onChange={jest.fn()} />);
    expect(screen.getByText('1.4×')).toBeTruthy();
  });
});
