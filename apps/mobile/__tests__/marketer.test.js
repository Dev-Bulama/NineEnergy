import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import { BOOT, USER, calls, client, server, signedIn } from './helpers';

const base = (extra = {}) => ({
  'GET /bootstrap': [200, { ...BOOT, chat: { url: null } }],
  'GET /auth/me': [200, { user: USER }],
  'GET /dashboard': [200, { balance: 250_000, unread: 0, recent: [] }],
  'GET /catalogue': [200, { categories: [] }],
  ...extra,
});
const DASH = {
  isMarketer: true,
  code: 'MK7KY5QU',
  status: 'active',
  state: 'Kano',
  counts: { total: 2, active: 1, pending: 1, today: 0, thisWeek: 2, thisMonth: 2 },
  page: 1,
  pageSize: 25,
  items: [
    { name: 'Ada O.', joinedAt: '2026-12-20T10:00:00Z', verified: true, hasPurchased: true },
    { name: 'Musa B.', joinedAt: '2026-12-19T10:00:00Z', verified: true, hasPurchased: false },
  ],
};

beforeEach(async () => {
  Keychain.__store.clear();
  await signedIn();
});

const open = async () => {
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByRole('button', { name: /Settings/ }));
  await fireEvent.press(await screen.findByText('Marketer'));
};

test('customers who haven’t bought yet are told how many purchases they need', async () => {
  server(
    base({
      'GET /marketer/me': [
        200,
        { isMarketer: false, enabled: true, minPurchases: 1, purchases: 0, eligible: false },
      ],
    }),
  );
  await open();
  expect(await screen.findByTestId('marketer-progress')).toHaveTextContent('0 of 1 purchases made');
  expect(screen.queryByTestId('marketer-join')).toBeNull();
});

test('an eligible customer joins and gets a marketer code with their sign-ups', async () => {
  server(
    base({
      'GET /marketer/me': [
        200,
        { isMarketer: false, enabled: true, minPurchases: 1, purchases: 3, eligible: true },
      ],
      'POST /marketer/join': (init) => {
        expect(JSON.parse(init.body)).toEqual({ state: 'Abia', acceptTerms: true });
        return [201, DASH];
      },
    }),
  );
  await open();
  await fireEvent.press(await screen.findByTestId('marketer-state'));
  await fireEvent.press(await screen.findByText('Abia'));
  await fireEvent.press(screen.getByTestId('marketer-terms'));
  await fireEvent.press(screen.getByTestId('marketer-join'));
  await waitFor(() => expect(calls('POST /marketer/join')).toHaveLength(1));
  expect(await screen.findByTestId('marketer-code')).toHaveTextContent('MK7KY5QU');
  expect(screen.getByText('Ada O.')).toBeTruthy();
  expect(screen.getByText('Not bought yet')).toBeTruthy();
});

test('shares the code to WhatsApp (chat picker) and other apps', async () => {
  const { Linking } = require('react-native');
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  server(base({ 'GET /marketer/me': [200, DASH] }));
  await open();
  await fireEvent.press(await screen.findByTestId('share-whatsapp'));
  expect(openURL).toHaveBeenCalledWith(
    expect.stringMatching(/^whatsapp:\/\/send\?text=.*MK7KY5QU/),
  );
  await fireEvent.press(screen.getByTestId('share-telegram'));
  expect(openURL).toHaveBeenLastCalledWith(expect.stringMatching(/^tg:\/\/msg\?text=/));
  expect(screen.getByTestId('share-facebook')).toBeTruthy();
  expect(screen.getByTestId('share-more')).toBeTruthy();
  openURL.mockRestore();
});
