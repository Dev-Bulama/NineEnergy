import { render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import { API_URL, setApiUrl } from '../src/config';
import { BOOT, json, client, signedIn } from './helpers';

const HOME = 'http://localhost:4000';
const TEST = 'http://localhost:4001';
const TOKENS = 'com.thenineenergy.app.tokens';

/** Each server answers /bootstrap; `down` servers refuse the connection. */
function servers({ homeChoice, down = [] }) {
  global.fetch = jest.fn(async (url) => {
    const base = url.slice(0, url.indexOf('/api/v1'));
    if (down.includes(base)) throw new TypeError('Network request failed');
    if (url.endsWith('/api/v1/bootstrap'))
      return json(200, { ...BOOT, appServer: { url: base === HOME ? homeChoice : null } });
    return json(404, { error: { code: 'NOT_FOUND', message: url } });
  });
}
const asked = (base) => fetch.mock.calls.filter(([u]) => u.startsWith(`${base}/`)).length;

beforeEach(async () => {
  Keychain.__store.clear();
  await AsyncStorage.removeItem('pref.server');
  setApiUrl(null);
});

test('follows the admin to the test server and signs the user out', async () => {
  await signedIn();
  servers({ homeChoice: TEST });
  await render(<App client={client()} />);
  await waitFor(() => expect(API_URL).toBe(TEST));
  expect(await screen.findByText('I already have an account')).toBeTruthy();
  expect(Keychain.__store.has(TOKENS)).toBe(false);
  expect(JSON.parse(await AsyncStorage.getItem('pref.server'))).toBe(TEST);
  await waitFor(() => expect(asked(TEST)).toBeGreaterThan(1)); // checked, then used
});

test('comes back to the live server when the admin switches back', async () => {
  await AsyncStorage.setItem('pref.server', JSON.stringify(TEST));
  servers({ homeChoice: null });
  await render(<App client={client()} />);
  await waitFor(() => expect(API_URL).toBe(HOME));
  expect(await AsyncStorage.getItem('pref.server')).toBe('null');
});

test('stays put when the new server does not answer', async () => {
  await signedIn();
  servers({ homeChoice: TEST, down: [TEST] });
  await render(<App client={client()} />);
  await waitFor(() => expect(asked(TEST)).toBe(1));
  expect(API_URL).toBe(HOME);
  expect(Keychain.__store.has(TOKENS)).toBe(true);
});

test('ignores an address that is not a plain site address', async () => {
  servers({ homeChoice: 'javascript:alert(1)' });
  await render(<App client={client()} />);
  await screen.findByText('I already have an account');
  expect(API_URL).toBe(HOME);
  expect(fetch.mock.calls.every(([u]) => u.startsWith(`${HOME}/`))).toBe(true);
});
