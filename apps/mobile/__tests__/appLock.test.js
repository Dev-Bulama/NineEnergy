import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import { BOOT, USER, client, server, signedIn } from './helpers';

const UNLOCK = 'com.thenineenergy.app.unlock';
const routes = (extra = {}) => ({
  'GET /bootstrap': [200, BOOT],
  'GET /auth/me': [200, { user: USER }],
  'GET /dashboard': [200, { balance: 1_000_000, unread: 0, recent: [] }],
  'POST /auth/logout': [200, { ok: true }],
  ...extra,
});

beforeEach(async () => {
  Keychain.__store.clear();
  Keychain.getSupportedBiometryType.mockResolvedValue('Fingerprint');
  await signedIn();
});
afterEach(() => {
  Keychain.getSupportedBiometryType.mockResolvedValue(null);
});

test('turn on fingerprint sign-in in Settings; it scans once to confirm', async () => {
  server(routes());
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByTestId('tab-settings'));
  const sw = await screen.findByTestId('app-lock-switch');
  expect(sw.props.value).toBe(false);
  await fireEvent(sw, 'valueChange', true);
  await waitFor(() => expect(screen.getByTestId('app-lock-switch').props.value).toBe(true));
  expect(Keychain.__store.has(UNLOCK)).toBe(true);
  // Kept behind the biometric check, on this device only.
  const saved = Keychain.setGenericPassword.mock.calls.find(([, , o]) => o?.service === UNLOCK);
  expect(saved[2].accessControl).toBe(Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET);
  expect(screen.getByText('The app asks for your fingerprint when you open it.')).toBeTruthy();

  await fireEvent(screen.getByTestId('app-lock-switch'), 'valueChange', false);
  await waitFor(() => expect(Keychain.__store.has(UNLOCK)).toBe(false));
});

test('a failed scan when turning it on leaves it off', async () => {
  server(routes());
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByTestId('tab-settings'));
  Keychain.getGenericPassword.mockRejectedValueOnce(new Error('cancelled'));
  await fireEvent(await screen.findByTestId('app-lock-switch'), 'valueChange', true);
  await waitFor(() => expect(Keychain.getGenericPassword).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByTestId('app-lock-switch').props.value).toBe(false));
  expect(Keychain.__store.has(UNLOCK)).toBe(false);
});

test('with the lock on, the app opens behind it and the fingerprint opens it', async () => {
  await Keychain.setGenericPassword('unlock', 'k', { service: UNLOCK });
  server(routes());
  // First scan cancelled: the screen stays, with a way to try again.
  let scans = 0;
  Keychain.getGenericPassword.mockImplementation(async (o = {}) => {
    if (o.service === UNLOCK && ++scans === 1) throw new Error('cancelled');
    return Keychain.__store.get(o.service || 'default') || false;
  });
  await render(<App client={client()} />);
  expect(await screen.findByTestId('unlock-screen')).toBeTruthy();
  expect(screen.getByText('Welcome back, Ada')).toBeTruthy();
  expect(await screen.findByText(/That didn’t work/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('unlock-button'));
  await waitFor(() => expect(screen.queryByTestId('unlock-screen')).toBeNull());
  expect(screen.getByTestId('wallet-card')).toBeTruthy();
  expect(scans).toBe(2);
  Keychain.getGenericPassword.mockImplementation(
    async (o = {}) => Keychain.__store.get(o.service || 'default') || false,
  );
});

test('“Sign in with password instead” signs out and clears the lock', async () => {
  await Keychain.setGenericPassword('unlock', 'k', { service: UNLOCK });
  server(routes());
  Keychain.getGenericPassword.mockImplementation(async (o = {}) => {
    if (o.service === UNLOCK) throw new Error('enrolment changed');
    return Keychain.__store.get(o.service || 'default') || false;
  });
  try {
    await render(<App client={client()} />);
    await fireEvent.press(await screen.findByText('Sign in with password instead'));
    expect(await screen.findByText('I already have an account')).toBeTruthy();
    expect(Keychain.__store.has(UNLOCK)).toBe(false);
    expect(Keychain.__store.has('com.thenineenergy.app.tokens')).toBe(false);
  } finally {
    Keychain.getGenericPassword.mockImplementation(
      async (o = {}) => Keychain.__store.get(o.service || 'default') || false,
    );
  }
});

test('on a Face ID iPhone, Settings offers Face ID sign-in', async () => {
  Keychain.getSupportedBiometryType.mockResolvedValue('FaceID');
  server(routes());
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByTestId('tab-settings'));
  expect(await screen.findByText('Sign in with Face ID')).toBeTruthy();
  await fireEvent(screen.getByTestId('app-lock-switch'), 'valueChange', true);
  expect(await screen.findByText('The app asks for your Face ID when you open it.')).toBeTruthy();
});

test('Settings shows which server the app talks to, under the version', async () => {
  server(routes());
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByTestId('tab-settings'));
  expect(await screen.findByText(/Server: [a-z0-9.-]+/)).toBeTruthy();
});
