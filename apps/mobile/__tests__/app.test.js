import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient } from '@tanstack/react-query';
import * as Keychain from 'react-native-keychain';
import App from '../App';

const json = (status, body) => ({
  ok: status < 400,
  status,
  text: async () => JSON.stringify(body),
});
const BOOT = {
  maintenance: false,
  minAppVersion: { ios: '1.0.0', android: '1.0.0' },
  features: {},
};
const USER = {
  firstName: 'Ada',
  lastName: 'Obi',
  email: 'ada@example.com',
  customerId: 'NE-100200',
  needsVerification: false,
  verificationRequired: { email: true, phone: false },
};
const DASH = {
  balance: 1250000,
  unread: 2,
  recent: [
    {
      reference: 'NE-1',
      service: { shortName: 'Electricity Token', category: 'electricity' },
      total: 500000,
      status: 'successful',
      createdAt: '2026-12-07T09:15:00Z',
    },
  ],
};

/** Route fetch by path; each handler returns [status, body]. */
function server(routes) {
  global.fetch = jest.fn(async (url, init = {}) => {
    const path = url.replace('http://localhost:4000/api/v1', '');
    const key = `${init.method || 'GET'} ${path}`;
    const h = routes[key];
    if (!h) return json(404, { error: { code: 'NOT_FOUND', message: key } });
    const [status, body] = typeof h === 'function' ? h(init) : h;
    return json(status, body);
  });
}

const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });

beforeEach(() => Keychain.__store.clear());

test('signed out: welcome, then sign in with email and password', async () => {
  server({
    'GET /bootstrap': [200, BOOT],
    'POST /auth/login': (init) => {
      expect(JSON.parse(init.body)).toMatchObject({
        identifier: 'ada@example.com',
        password: 'secret123',
      });
      return [200, { user: USER, tokens: { accessToken: 'a', refreshToken: 'r' } }];
    },
    'GET /dashboard': [200, DASH],
  });
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByText('I already have an account'));
  await fireEvent.press(await screen.findByText('Sign in'));
  expect(await screen.findByText('Enter your email or phone number')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('login-identifier'), 'ada@example.com');
  await fireEvent.changeText(screen.getByTestId('login-password'), 'secret123');
  await fireEvent.press(screen.getByTestId('login-submit'));
  expect(await screen.findByText('Hello, Ada 👋')).toBeTruthy();
  expect(await screen.findByText('₦12,500.00')).toBeTruthy();
  expect(screen.getByText('Electricity Token')).toBeTruthy();
  expect(screen.getByLabelText('Notifications, 2 unread')).toBeTruthy();
  expect(
    JSON.parse(
      (await Keychain.getGenericPassword({ service: 'com.thenineenergy.app.tokens' })).password,
    ),
  ).toEqual({
    accessToken: 'a',
    refreshToken: 'r',
  });
});

test('two-step sign-in keeps the device trust token', async () => {
  server({
    'GET /bootstrap': [200, BOOT],
    'POST /auth/login': [
      200,
      {
        mfaRequired: true,
        method: 'sms',
        destination: '+234 *** *** 78',
        mfaToken: 'mfa-token-123',
      },
    ],
    'POST /auth/2fa/verify': (init) => {
      expect(JSON.parse(init.body)).toEqual({
        mfaToken: 'mfa-token-123',
        code: '123456',
        rememberDevice: true,
      });
      return [
        200,
        {
          user: USER,
          tokens: { accessToken: 'a', refreshToken: 'r' },
          deviceTrustToken: 'trust-1',
        },
      ];
    },
    'GET /dashboard': [200, DASH],
  });
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByText('I already have an account'));
  await fireEvent.changeText(await screen.findByTestId('login-identifier'), 'ada@example.com');
  await fireEvent.changeText(screen.getByTestId('login-password'), 'secret123');
  await fireEvent.press(screen.getByTestId('login-submit'));
  expect(await screen.findByText(/sent to \+234 \*\*\* \*\*\* 78/)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('mfa-code'), '123456');
  await fireEvent.press(screen.getByText('Verify and sign in'));
  expect(await screen.findByText('Hello, Ada 👋')).toBeTruthy();
  expect(
    (await Keychain.getGenericPassword({ service: 'com.thenineenergy.app.trust' })).password,
  ).toBe('trust-1');
});

test('sign-up checks the form with the shared rules before sending', async () => {
  server({ 'GET /bootstrap': [200, BOOT] });
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByText('Get started'));
  await fireEvent.press(await screen.findByTestId('signup-submit'));
  expect(await screen.findByText('You must accept the Terms and Privacy Policy')).toBeTruthy();
  expect(fetch.mock.calls.filter(([u]) => u.includes('/auth/signup'))).toHaveLength(0);
});

test('unverified users see the verify screen and can confirm their email', async () => {
  await Keychain.setGenericPassword(
    'tokens',
    JSON.stringify({ accessToken: 'a', refreshToken: 'r' }),
    {
      service: 'com.thenineenergy.app.tokens',
    },
  );
  server({
    'GET /bootstrap': [200, BOOT],
    'GET /auth/me': [200, { user: { ...USER, needsVerification: true, emailVerified: false } }],
    'POST /auth/verify/email/send': [202, { destination: 'a***@example.com' }],
    'POST /auth/verify/email': [200, { user: USER }],
    'GET /dashboard': [200, DASH],
  });
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByTestId('verify-send'));
  expect(await screen.findByText('We sent a 6-digit code to a***@example.com.')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('verify-code'), '654321');
  await fireEvent.press(screen.getByText('Verify'));
  expect(await screen.findByText('Hello, Ada 👋')).toBeTruthy();
});

test('an old app version is blocked until updated', async () => {
  server({ 'GET /bootstrap': [200, { ...BOOT, minAppVersion: { ios: '2.0.0' } }] });
  await render(<App client={client()} />);
  expect(await screen.findByText('Time to update')).toBeTruthy();
  expect(screen.getByText(/update to version 2.0.0/)).toBeTruthy();
});

test('maintenance mode shows the admin message', async () => {
  server({
    'GET /bootstrap': [
      200,
      { ...BOOT, maintenance: true, maintenanceMessage: 'Upgrading meters.' },
    ],
  });
  await render(<App client={client()} />);
  expect(await screen.findByText('Upgrading meters.')).toBeTruthy();
});

test('settings switches between dark and light', async () => {
  await Keychain.setGenericPassword(
    'tokens',
    JSON.stringify({ accessToken: 'a', refreshToken: 'r' }),
    {
      service: 'com.thenineenergy.app.tokens',
    },
  );
  server({
    'GET /bootstrap': [200, BOOT],
    'GET /auth/me': [200, { user: USER }],
    'GET /dashboard': [200, DASH],
  });
  await render(<App client={client()} />);
  await screen.findByText('Hello, Ada 👋');
  await fireEvent.press(screen.getByText('Settings'));
  expect(await screen.findByText('Customer ID: NE-100200')).toBeTruthy();
  const light = screen.getByRole('radio', { name: 'Light' });
  expect(light.props.accessibilityState.checked).toBe(false);
  await fireEvent.press(light);
  await waitFor(() =>
    expect(screen.getByRole('radio', { name: 'Light' }).props.accessibilityState.checked).toBe(
      true,
    ),
  );
});
