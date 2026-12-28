import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../test/renderWithProviders';
import { JoinCapsuleConfirmHost, joinCapsuleConfirm } from '../JoinCapsuleConfirm';

// Each mount is one time the app asks iOS to present the sheet.
let mockMounts = 0;
let mockShown: () => void;
jest.mock('../capsule/Sheet', () => {
  const { useEffect } = require('react');
  return {
    __esModule: true,
    default: (p: any) => {
      useEffect(() => { mockMounts++; }, []);
      mockShown = p.onShown;
      return p.visible ? p.children : null;
    },
  };
});
jest.mock('../../lib/navigationRef', () => ({ navigationRef: { isReady: () => true, navigate: jest.fn() } }));
jest.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: [{ id: 'cap-1', title: 'Beach trip', owner_name: 'Maya', member_count: 1 }], error: null }),
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
  },
}));

it('an invite opened over a photo comes up once the photo has closed', async () => {
  jest.useFakeTimers();
  await render(<JoinCapsuleConfirmHost />, { wrapper: AllProviders });
  await act(async () => { await joinCapsuleConfirm.request('cap-1'); });
  expect(mockMounts).toBe(1);
  // iOS refused it, so nothing reports it shown.
  for (let s = 0; s < 3; s++) await act(async () => { jest.advanceTimersByTime(1000); });
  expect(mockMounts).toBe(4);
  // The photo closed and this one got through.
  await act(async () => { mockShown(); });
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(mockMounts).toBe(4);
  expect(screen.getByText('Beach trip')).toBeTruthy();
  await act(async () => { joinCapsuleConfirm.hide(); });
  jest.useRealTimers();
});
