import { proGateHit } from '../proGate';

const mockShow = jest.fn();
jest.mock('../limitSheet', () => ({ limitSheet: { show: (s: unknown) => mockShow(s) } }));
jest.mock('../purchases', () => ({ presentPaywall: jest.fn() }));

beforeEach(() => mockShow.mockClear());
const sheet = () => mockShow.mock.calls[0][0];
const labels = () => sheet().actions.map((a: { label: string }) => a.label);

test.each([
  ['syncing', 'Finishing your purchase', "Capsule Pro is active, but this capsule hasn't caught up yet. It usually takes about a minute. Please try again shortly."],
  ['checking', 'Checking your plan', "We couldn't confirm your plan yet. Please try again in a moment."],
] as const)('an owner whose plan is %s is never sold to', (plan, title, message) => {
  proGateHit({ currentUserIsHost: true, plan, title: 'Capsule Pro', ownerMessage: 'Upgrade', guestMessage: '' });
  expect(sheet()).toMatchObject({ title, message });
  expect(labels()).toEqual(['Got it']);
});

test('without a plan the owner still gets the upgrade, and a guest never does', () => {
  proGateHit({ currentUserIsHost: true, plan: null, guestMessage: '' });
  expect(labels()).toEqual(['Upgrade to Capsule Pro', 'Not now']);
  mockShow.mockClear();
  proGateHit({ currentUserIsHost: false, plan: 'syncing', guestMessage: 'Full' });
  expect(sheet().message).toBe('Full');
  expect(labels()).toEqual(['Got it']);
});
