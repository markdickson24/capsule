import React from 'react';
import { Linking } from 'react-native';
import { render, fireEvent, waitFor, screen } from '@testing-library/react-native';
import { AllProviders } from '../../../../test/renderWithProviders';
import SettingsScreen from '../SettingsScreen';

let mockEntitlements: any;
jest.mock('../../../hooks/useEntitlements', () => ({ useEntitlements: () => mockEntitlements }));
jest.mock('../../../lib/supabase', () => ({
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) }, },
}));

async function openSheet() {
  await render(
    <AllProviders>
      <SettingsScreen {...({ navigation: { goBack: jest.fn(), navigate: jest.fn() } } as any)} />
    </AllProviders>,
  );
  await fireEvent.press(screen.getByText('Delete my account'));
  await waitFor(() => screen.getByText('Delete your account?'));
}

describe('Delete account: billing notice', () => {
  it('warns a renewing subscriber and links to Apple', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    mockEntitlements = {
      isPro: true,
      loading: false,
      customerInfo: {
        activeSubscriptions: ['m'],
        subscriptionsByProductIdentifier: { m: { isActive: true, willRenew: true } },
        entitlements: { active: { 'Capsule Pro': { willRenew: true, expirationDate: 'x', store: 'APP_STORE' } } },
      },
    };
    await openSheet();
    expect(screen.getByText(/does not cancel your Capsule Pro subscription/)).toBeTruthy();
    // The settings row behind the sheet has the same label for Pro users.
    const links = screen.getAllByText('Manage subscription');
    await fireEvent.press(links[links.length - 1]);
    expect(open).toHaveBeenCalledWith('https://apps.apple.com/account/subscriptions');
  });

  it('says nothing to a confirmed free user', async () => {
    mockEntitlements = { isPro: false, loading: false, customerInfo: null };
    await openSheet();
    expect(screen.queryByText(/subscription/i)).toBeNull();
    expect(screen.queryByText('Manage subscription')).toBeNull();
  });
});
