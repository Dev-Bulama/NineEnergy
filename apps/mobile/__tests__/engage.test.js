import { Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import notifee from '@notifee/react-native';
import { onMessage } from '@react-native-firebase/messaging';
import App from '../App';
import { pathFromUrl } from '../src/lib/openLink';
import { BOOT, USER, calls, client, server, signedIn } from './helpers';

const NO_BANNERS = {
  version: 1,
  popups: [],
  hero: { dashboard: [] },
  inline: { app_home: [], purchase_success: [], receipt: [] },
  marquee: [],
  announcements: [],
};
const WALLET = {
  balance: 250_000,
  status: 'active',
  currency: 'NGN',
  virtualAccount: null,
  virtualAccountsEnabled: false,
  funding: { bearer: 'customer', limits: { minFunding: 10_000, maxFunding: 100_000_000 } },
};
const base = (extra = {}) => ({
  'GET /bootstrap': [200, { ...BOOT, chat: { url: null } }],
  'GET /auth/me': [200, { user: USER }],
  'GET /dashboard': [200, { balance: 250_000, unread: 0, recent: [] }],
  'GET /catalogue': [200, { categories: [] }],
  'GET /content/placements': [200, NO_BANNERS],
  'POST /content/events': [204, {}],
  'PUT /account/push-token': [204, {}],
  'GET /wallet': [200, WALLET],
  'GET /wallet/history': [200, { items: [], total: 0, page: 1, pageSize: 20 }],
  ...extra,
});

beforeEach(async () => {
  jest.clearAllMocks();
  Keychain.__store.clear();
  await AsyncStorage.removeItem('pref.pushAsked');
  require('@notifee/react-native').__settings.authorizationStatus = 0;
  await signedIn();
});

test('explains notifications first, then asks and registers this phone', async () => {
  const f = server(base());
  await render(<App client={client()} />);
  expect(await screen.findByText('Get your token the moment it’s ready')).toBeTruthy();
  expect(calls('PUT /account/push-token')).toHaveLength(0); // nothing before permission
  await fireEvent.press(screen.getByTestId('push-allow'));
  await waitFor(() => expect(calls('PUT /account/push-token')).toHaveLength(1));
  const [, init] = calls('PUT /account/push-token')[0];
  // Jest runs as iOS: the token is Apple's, which the server sends to directly.
  expect(JSON.parse(init.body)).toEqual({ token: 'a'.repeat(64), platform: 'ios' });
  expect(notifee.requestPermission).toHaveBeenCalled();
  expect(screen.queryByTestId('push-prompt')).toBeNull();
  expect(f).toHaveBeenCalled();

  // A push that arrives while the app is open is shown on the right channel.
  const handler = onMessage.mock.calls.at(-1)[1];
  await act(() =>
    handler({
      notification: { title: 'Wallet funded', body: '₦5,000 added' },
      data: { link: '/app/wallet', category: 'wallet' },
    }),
  );
  expect(notifee.displayNotification).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'Wallet funded',
      android: expect.objectContaining({ channelId: 'account' }),
    }),
  );
});

test('"Not now" hides the card for good', async () => {
  server(base());
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByText('Not now'));
  expect(screen.queryByTestId('push-prompt')).toBeNull();
  expect(await AsyncStorage.getItem('pref.pushAsked')).toBe('"1"');
  expect(notifee.requestPermission).not.toHaveBeenCalled();
});

test('maps app links from the website, emails and the app scheme', () => {
  expect(pathFromUrl('thenineenergy://app/wallet')).toBe('/app/wallet');
  expect(pathFromUrl('https://thenineenergy.com/app/transactions/NE-1')).toBe(
    '/app/transactions/NE-1',
  );
  expect(pathFromUrl('https://www.thenineenergy.com/app/buy/data?service=mtn-data')).toBe(
    '/app/buy/data?service=mtn-data',
  );
  expect(pathFromUrl('http://localhost:4000/app/wallet')).toBe('/app/wallet'); // this build's site
  expect(pathFromUrl('https://thenineenergy.com/about')).toBeNull(); // not an app page
  expect(pathFromUrl('https://evil.example/app/wallet')).toBeNull();
  expect(pathFromUrl('https://thenineenergy.com.evil.example/app/wallet')).toBeNull();
});

test('a link that opened the app goes to its screen once signed in', async () => {
  jest
    .spyOn(Linking, 'getInitialURL')
    .mockResolvedValueOnce('https://thenineenergy.com/app/wallet');
  server(base());
  await render(<App client={client()} />);
  expect(await screen.findByText('Wallet balance')).toBeTruthy();
});

test('shows banners from Admin › Content and records what was seen', async () => {
  server(
    base({
      'GET /content/placements': [
        200,
        {
          ...NO_BANNERS,
          announcements: [
            {
              id: 7,
              title: 'Planned maintenance',
              body: 'Sunday 2am to 3am.',
              dismissible: true,
              style: { tone: 'warning' },
            },
          ],
          inline: {
            ...NO_BANNERS.inline,
            app_home: [
              {
                id: 8,
                title: 'Data at a discount',
                body: 'MTN bundles this week.',
                cta: { kind: 'service', text: 'Buy data', category: 'data', service: 'mtn-data' },
              },
            ],
          },
        },
      ],
    }),
  );
  await render(<App client={client()} />);
  expect(await screen.findByText('Planned maintenance')).toBeTruthy();
  expect(await screen.findByText('Data at a discount')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Close notice'));
  expect(screen.queryByText('Planned maintenance')).toBeNull();
  await waitFor(() => expect(calls('POST /content/events').length).toBeGreaterThan(0), {
    timeout: 3000,
  });
  const sent = calls('POST /content/events').flatMap(([, i]) => JSON.parse(i.body).events);
  expect(sent).toEqual(
    expect.arrayContaining([
      { bannerId: 7, type: 'impression' },
      { bannerId: 7, type: 'dismiss' },
    ]),
  );
});

test('says when the phone is offline', async () => {
  server(base());
  await render(<App client={client()} />);
  await screen.findByText('Wallet balance', {}, { timeout: 100 }).catch(() => {});
  expect(screen.queryByTestId('offline-banner')).toBeNull();
  await act(async () => {
    for (const [fn] of NetInfo.addEventListener.mock.calls) fn({ isConnected: false });
  });
  expect(screen.getByText('You’re offline. Showing what was last loaded.')).toBeTruthy();
  await act(async () => {
    for (const [fn] of NetInfo.addEventListener.mock.calls)
      fn({ isConnected: true, isInternetReachable: true });
  });
  expect(screen.queryByTestId('offline-banner')).toBeNull();
});
