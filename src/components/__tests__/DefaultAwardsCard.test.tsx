import React from 'react';
import { render, fireEvent, waitFor, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../test/renderWithProviders';
import DefaultAwardsCard from '../DefaultAwardsCard';

const mockLoad = jest.fn();
jest.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => {
      const chain: any = {
        select: () => chain, eq: () => chain, order: () => chain,
        then: (res: any, rej: any) => mockLoad().then(res, rej),
      };
      return chain;
    },
    rpc: jest.fn(),
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
  },
}));

const card = () => (
  <AllProviders>
    <DefaultAwardsCard mode="manage" capsuleId="c1" occasion="general" />
  </AllProviders>
);
const loaded = { data: [{ label: 'Best Smile', target_type: 'person' }], error: null };

describe('DefaultAwardsCard load failure', () => {
  beforeEach(() => mockLoad.mockReset());

  it.each([
    ['returns an error', () => Promise.resolve({ data: null, error: { message: 'offline' } })],
    ['throws', () => Promise.reject(new Error('offline'))],
  ])('offers a retry and no Shuffle when the read %s', async (_name, fail) => {
    mockLoad.mockImplementationOnce(fail).mockResolvedValue(loaded);
    await render(card());

    const retry = await waitFor(() => screen.getByText('Try again'));
    expect(screen.queryByText('Shuffle all')).toBeNull();
    expect(screen.queryByText(/No default awards/)).toBeNull();

    await fireEvent.press(retry);
    await waitFor(() => screen.getByText('Best Smile'));
    expect(screen.getByText('Shuffle all')).toBeTruthy();
  });
});
