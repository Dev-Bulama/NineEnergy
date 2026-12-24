/**
 * Things that only go wrong on real phones: broken secure storage, dead connections,
 * the app's own App Links, bank-app links inside the payment page, and the keyboard on
 * Android 15+.
 */
import { Keyboard, Linking, Platform, View } from 'react-native';
import { render, act, fireEvent } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';
import { api, ApiError } from '../src/api/client';
import { getTokens, setTokens } from '../src/auth/storage';
import { websiteUrl } from '../src/lib/website';
import { intentTargets } from '../src/screens/app/WebPage';
import WebPage from '../src/screens/app/WebPage';
import { ThemeProvider } from '../src/theme';
import { useKeyboardInset } from '../src/lib/useKeyboardInset';

beforeEach(() => {
  Keychain.__store.clear();
  jest.clearAllMocks();
});

test('unreadable secure storage counts as signed out instead of hanging the app', async () => {
  await setTokens({ accessToken: 'a', refreshToken: 'r' });
  Keychain.getGenericPassword.mockRejectedValueOnce(new Error('Decryption failed'));
  expect(await getTokens()).toBeNull();
  // The broken entry is wiped so the next launch is clean.
  expect(Keychain.resetGenericPassword).toHaveBeenCalledWith(
    expect.objectContaining({ service: 'com.thenineenergy.app.tokens' }),
  );
  Keychain.setGenericPassword.mockRejectedValueOnce(new Error('Keystore busy'));
  await expect(setTokens({ accessToken: 'b' })).resolves.toBeUndefined();
});

test('a request that never answers gives up with a clear message', async () => {
  global.fetch = jest.fn(
    (url, { signal }) =>
      new Promise((resolve, reject) =>
        signal.addEventListener('abort', () =>
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })),
        ),
      ),
  );
  const err = await api('/wallet', { timeout: 50 }).catch((e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect(err.status).toBe(0);
  expect(err.code).toBe('TIMEOUT');
  expect(err.message).toMatch(/too slow/);
});

test('website pages under /app open through sign-in, never as an App Link back into the app', () => {
  expect(websiteUrl('/app/settings/security')).toBe(
    'http://localhost:4000/login?next=%2Fapp%2Fsettings%2Fsecurity',
  );
  expect(websiteUrl('/app')).toBe('http://localhost:4000/login?next=%2Fapp');
  expect(websiteUrl('/terms')).toBe('http://localhost:4000/terms');
  expect(websiteUrl('/apples')).toBe('http://localhost:4000/apples');
});

test('bank-app intent links become the app link, then the fallback, then the store', () => {
  expect(
    intentTargets(
      'intent://pay/123#Intent;scheme=bankapp;package=com.bank.app;S.browser_fallback_url=https%3A%2F%2Fbank.test%2Fpay;end',
    ),
  ).toEqual(['bankapp://pay/123', 'https://bank.test/pay', 'market://details?id=com.bank.app']);
  expect(intentTargets('tel:*737*1#')).toEqual(['tel:*737*1#']);
});

test('the payment page hands bank and USSD links to the phone and catches the return', async () => {
  const navigation = { replace: jest.fn() };
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const route = {
    params: {
      url: 'https://checkout.test/pay/1',
      returnPaths: ['/app/wallet/callback'],
      onReturn: { screen: 'FundingResult', params: { reference: 'F1' } },
    },
  };
  const s = await render(
    <ThemeProvider mode="dark" setMode={() => {}}>
      <WebPage route={route} navigation={navigation} />
    </ThemeProvider>,
  );
  const web = s.getByTestId('webview');
  expect(web.props.onShouldStartLoadWithRequest({ url: 'tel:*737*1#', isTopFrame: true })).toBe(
    false,
  );
  expect(open).toHaveBeenCalledWith('tel:*737*1#');
  expect(web.props.onShouldStartLoadWithRequest({ url: 'https://checkout.test/next' })).toBe(true);
  // A redirect seen only as a navigation change still returns to the app, once.
  web.props.onNavigationStateChange({ url: 'https://site.test/app/wallet/callback?ref=F1' });
  web.props.onShouldStartLoadWithRequest({ url: 'https://site.test/app/wallet/callback' });
  expect(navigation.replace).toHaveBeenCalledTimes(1);
  expect(navigation.replace).toHaveBeenCalledWith(
    'FundingResult',
    expect.objectContaining({ reference: 'F1', returnedTo: '/app/wallet/callback' }),
  );
  open.mockRestore();
});

describe('keyboard on Android', () => {
  const original = Platform.OS;
  beforeAll(() => {
    Platform.OS = 'android';
  });
  afterAll(() => {
    Platform.OS = original;
  });

  function Probe({ frame }) {
    const kb = useKeyboardInset();
    // The test stands in for the native measurement of the view's place on screen.
    kb.ref.current = { measureInWindow: (cb) => cb(0, frame.y, 400, frame.height) };
    return <View testID="probe" onLayout={kb.onLayout} style={{ paddingBottom: kb.inset }} />;
  }

  test('pads by the part of the screen the keyboard covers (Android 15+)', async () => {
    const listeners = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
      listeners[name] = fn;
      return { remove: jest.fn() };
    });
    const s = await render(<Probe frame={{ y: 0, height: 800 }} />);
    await act(async () => listeners.keyboardDidShow({ endCoordinates: { screenY: 500 } }));
    expect(s.getByTestId('probe').props.style.paddingBottom).toBe(300);
    await act(async () => listeners.keyboardDidHide());
    expect(s.getByTestId('probe').props.style.paddingBottom).toBe(0);
  });

  test('adds nothing where the system already shrank the window (Android 14 and older)', async () => {
    const listeners = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
      listeners[name] = fn;
      return { remove: jest.fn() };
    });
    const s = await render(<Probe frame={{ y: 0, height: 500 }} />);
    await act(async () => listeners.keyboardDidShow({ endCoordinates: { screenY: 500 } }));
    fireEvent(s.getByTestId('probe'), 'layout', { nativeEvent: { layout: {} } });
    expect(s.getByTestId('probe').props.style.paddingBottom).toBe(0);
  });
});

test('every scrolling container lets the first tap through while a field is focused', () => {
  // A ScrollView or list without this swallows the first tap after typing (it only closes
  // the keyboard): "I tapped ₦1,000 and nothing happened".
  const fs = require('fs');
  const path = require('path');
  const missing = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.js')) {
        const src = fs.readFileSync(p, 'utf8');
        // The props up to the first child or self-closing end (arrows `=>` are skipped).
        for (const m of src.matchAll(/<(ScrollView|FlatList|SectionList)\b((?:=>|[^>])*)>/g))
          if (!m[2].includes('keyboardShouldPersistTaps')) missing.push(`${p}: ${m[1]}`);
      }
    }
  };
  walk(path.join(__dirname, '..', 'src'));
  expect(missing).toEqual([]);
});
