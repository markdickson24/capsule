const mockLogIn = jest.fn();
const mockLogOut = jest.fn(async () => ({}));
const mockPurchase = jest.fn();
const mockRestore = jest.fn();
const mockPaywall = jest.fn();
const mockPaywallIfNeeded = jest.fn();
const mockToastError = jest.fn();

jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: {
    configure: jest.fn(),
    setLogLevel: jest.fn(),
    logIn: (id: string) => mockLogIn(id),
    logOut: () => mockLogOut(),
    purchasePackage: (p: unknown) => mockPurchase(p),
    restorePurchases: () => mockRestore(),
  },
  LOG_LEVEL: { DEBUG: 'DEBUG' },
}));
jest.mock('react-native-purchases-ui', () => ({
  __esModule: true,
  default: {
    presentPaywall: () => mockPaywall(),
    presentPaywallIfNeeded: () => mockPaywallIfNeeded(),
  },
  PAYWALL_RESULT: { NOT_PRESENTED: 'NOT_PRESENTED', PURCHASED: 'PURCHASED', RESTORED: 'RESTORED' },
}));
jest.mock('../toast', () => ({ toast: { error: (m: string) => mockToastError(m) } }));
jest.mock('../sentry', () => ({ reportError: jest.fn() }));

const UNREACHABLE = "Couldn't reach the store. Check your connection and try again.";
let purchases: typeof import('../purchases.native');
let session: typeof import('../sessionStore').sessionStore;

function load(key: string | undefined = 'test_key') {
  jest.resetModules();
  if (key) process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY = key;
  else delete process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;
  purchases = require('../purchases.native');
  session = require('../sessionStore').sessionStore;
}
const signIn = (id: string) => session.set({ user: { id } } as any);
const offline = () => mockLogIn.mockRejectedValue(new Error('offline'));
const online = () => mockLogIn.mockResolvedValue({ customerInfo: {} });
function deferred() {
  let resolve!: (v: unknown) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockLogIn.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockPaywall.mockResolvedValue('PURCHASED');
  mockPaywallIfNeeded.mockResolvedValue('PURCHASED');
  mockPurchase.mockResolvedValue({ customerInfo: { entitlements: { active: {} } } });
  mockRestore.mockResolvedValue({ entitlements: { active: { 'Capsule Pro': {} } } });
  load();
  signIn('u1');
});

test('no money is taken while the purchase cannot be matched to the account', async () => {
  offline();
  expect(await purchases.presentPaywall()).toBe(false);
  expect(await purchases.presentProPaywallIfNeeded()).toBe(false);
  expect(mockToastError.mock.calls).toEqual([[UNREACHABLE], [UNREACHABLE]]);
  mockToastError.mockClear();
  expect(await purchases.purchasePackage({} as any)).toEqual({ status: 'error', message: UNREACHABLE });
  expect(mockToastError).not.toHaveBeenCalled();
  expect(mockPaywall).not.toHaveBeenCalled();
  expect(mockPaywallIfNeeded).not.toHaveBeenCalled();
  expect(mockPurchase).not.toHaveBeenCalled();
});

test('a logIn that failed at sign-in is retried at the tap, then remembered', async () => {
  offline();
  expect(await purchases.identifyUser('u1')).toBe(false);
  mockLogIn.mockClear();
  online();
  expect(await purchases.presentPaywall()).toBe(true);
  expect(mockLogIn).toHaveBeenCalledWith('u1');
  expect(await purchases.presentProPaywallIfNeeded()).toBe(true);
  expect(mockLogIn).toHaveBeenCalledTimes(1);
});

test('sign-in and a tap on Upgrade share one logIn', async () => {
  const d = deferred();
  mockLogIn.mockReturnValue(d.promise);
  const signInCall = purchases.identifyUser('u1');
  const tap = purchases.presentPaywall();
  d.resolve({});
  expect(await signInCall).toBe(true);
  expect(await tap).toBe(true);
  expect(mockLogIn).toHaveBeenCalledTimes(1);
});

test('an account switch during logIn does not record or restore the old account', async () => {
  const a = deferred();
  mockLogIn.mockImplementation((id: string) => (id === 'u1' ? a.promise : Promise.resolve({})));
  const first = purchases.identifyUser('u1');
  signIn('u2');
  expect(await purchases.identifyUser('u2')).toBe(true);
  a.reject(new Error('late'));
  expect(await first).toBe(false);
  // No retry of the old id on top of the new one.
  expect(mockLogIn.mock.calls).toEqual([['u1'], ['u2']]);
  expect(await purchases.identifyUser('u2')).toBe(true);
  expect(mockLogIn).toHaveBeenCalledTimes(2);
});

test('sign-out forgets who was identified', async () => {
  online();
  await purchases.identifyUser('u1');
  await purchases.resetUser();
  await purchases.identifyUser('u1');
  expect(mockLogIn).toHaveBeenCalledTimes(2);
});

test('restore goes ahead even when logIn fails', async () => {
  offline();
  expect(await purchases.restorePurchases()).toBe(true);
  expect(mockLogIn).toHaveBeenCalled();
});

test('without a RevenueCat key the paywall behaves as before', async () => {
  load('');
  signIn('u1');
  await purchases.presentPaywall();
  expect(mockPaywall).toHaveBeenCalled();
  expect(mockToastError).not.toHaveBeenCalled();
});
