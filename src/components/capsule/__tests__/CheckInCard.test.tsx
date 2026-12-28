import React from 'react';
import { Linking } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import CheckInCard from '../CheckInCard';

let mockAccuracy = 10;
let mockResult: any;

jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  requestForegroundPermissionsAsync: () => Promise.resolve({ status: 'granted' }),
  getCurrentPositionAsync: () => Promise.resolve({ coords: { latitude: 1, longitude: 2, accuracy: mockAccuracy } }),
}));
jest.mock('../../../lib/supabase', () => ({
  supabase: { rpc: jest.fn(() => Promise.resolve({ data: mockResult, error: null })) },
}));

const TOO_FAR = "Everyone's checked in, but you're too far apart.";
const ALONE = "You're the only one here so far. Someone else has to join before it can open.";
const APPROXIMATE = /only shared an approximate location/;
const PRECISE_FOR_ALL = "If you're all together, make sure Precise Location is on for Capsule on everyone's phone.";
const apart = { unlocked: false, checked_in: 2, total: 2, within_range: false };

async function checkIn(onCheckedIn = jest.fn(), alone = false) {
  await render(<CheckInCard capsuleId="c" accentColor="#fff" dateGate={false} alone={alone} initialCheckedIn={false} onCheckedIn={onCheckedIn} />);
  await fireEvent.press(screen.getByLabelText('Check in'));
}

describe('CheckInCard', () => {
  beforeEach(() => { mockAccuracy = 10; mockResult = apart; });

  // The live update was missed and the capsule is already open.
  it('reports every successful check-in, unlocked or not', async () => {
    const onCheckedIn = jest.fn();
    mockResult = { unlocked: false, checked_in: 1, total: 2, within_range: false };
    await checkIn(onCheckedIn);
    expect(onCheckedIn).toHaveBeenCalledTimes(1);
  });

  it('blames an approximate location rather than the distance', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as any);
    mockAccuracy = 3000;
    await checkIn();
    expect(screen.getByText(APPROXIMATE)).toBeTruthy();
    expect(screen.queryByText(TOO_FAR)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Open Settings' }));
    expect(openSettings).toHaveBeenCalled();
    // Fixed in Settings: the next try drops the warning.
    mockAccuracy = 10;
    await fireEvent.press(screen.getByLabelText("You're checked in. Tap to check in again."));
    expect(screen.queryByText(APPROXIMATE)).toBeNull();
  });

  it('tells a lone member someone else has to join first', async () => {
    mockResult = { unlocked: false, checked_in: 1, total: 1, within_range: false };
    await checkIn(undefined, true);
    expect(screen.getByText(ALONE)).toBeTruthy();
    expect(screen.queryByText(TOO_FAR)).toBeNull();
    expect(screen.queryByText('1 of 1 person here')).toBeNull();
  });

  // Someone joined after the screen loaded: the server's count wins.
  it('drops the lone member line once the check-in counts two', async () => {
    mockResult = { unlocked: false, checked_in: 1, total: 2, within_range: false };
    await checkIn(undefined, true);
    expect(screen.queryByText(ALONE)).toBeNull();
    expect(screen.getByText('1 of 2 people here')).toBeTruthy();
  });

  it('keeps the too-far line with a good fix and mentions the others', async () => {
    await checkIn();
    expect(screen.getByText(TOO_FAR)).toBeTruthy();
    expect(screen.getByText(PRECISE_FOR_ALL)).toBeTruthy();
    expect(screen.queryByText(APPROXIMATE)).toBeNull();
  });
});
