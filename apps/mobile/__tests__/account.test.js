import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import { routeForLink } from '../src/lib/links';
import { toIsoDate } from '../src/screens/settings/Kyc';
import { BOOT, USER, calls, client, server, signedIn } from './helpers';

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
  'GET /wallet': [200, WALLET],
  'GET /wallet/history': [200, { items: [], total: 0, page: 1, pageSize: 20 }],
  ...extra,
});

beforeEach(async () => {
  Keychain.__store.clear();
  await signedIn();
});

test('funds the wallet by card: fee shown, checkout opens, server confirms', async () => {
  let funded = false;
  server(
    base({
      'GET /wallet/quote': () => [
        200,
        { amount: 500_000, fee: 7_600, gross: 507_600, bearer: 'customer' },
      ],
      'POST /wallet/fund': (init) => {
        expect(JSON.parse(init.body)).toEqual({ amount: 500_000 });
        expect(init.headers['Idempotency-Key']).toMatch(/^m-/);
        return [
          201,
          {
            funding: {
              reference: 'WF-1',
              status: 'pending',
              authorizationUrl: 'https://checkout.paystack.com/x',
            },
          },
        ];
      },
      'POST /wallet/fundings/WF-1/verify': () => {
        funded = true;
        return [
          200,
          {
            funding: { reference: 'WF-1', status: 'successful', amount: 500_000 },
            balance: 750_000,
          },
        ];
      },
    }),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByText('Fund wallet'));
  expect(await screen.findByTestId('wallet-balance')).toHaveTextContent('₦2,500.00');
  await fireEvent.changeText(screen.getByTestId('fund-amount'), '5000');
  expect(await screen.findByText('Card fee ₦76.00 · you pay ₦5,076.00')).toBeTruthy();
  await fireEvent.press(await screen.findByText('Pay ₦5,076.00'));
  const web = await screen.findByTestId('webview');
  expect(web.props.source.uri).toBe('https://checkout.paystack.com/x');
  // Paystack sends the customer back to the website's callback page: the app takes over.
  let allowed;
  await act(async () => {
    allowed = web.props.onShouldStartLoadWithRequest({
      url: 'https://thenineenergy.com/app/wallet/callback?reference=WF-1',
    });
  });
  expect(allowed).toBe(false);
  expect(await screen.findByText('Wallet funded')).toBeTruthy();
  expect(funded).toBe(true);
  expect(screen.getByText('Balance: ₦7,500.00')).toBeTruthy();
});

test('transactions tab filters by status', async () => {
  server(
    base({
      'GET /transactions': () => [200, { items: [], total: 0, page: 1, pageSize: 20 }],
    }),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByRole('button', { name: /Transactions/ }));
  expect(
    await screen.findByText('No transactions yet. Your purchases will show here.'),
  ).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: 'Failed' }));
  await waitFor(() =>
    expect(calls('GET /transactions?page=1&pageSize=20&status=failed')).toHaveLength(1),
  );
  expect(await screen.findByText('No transactions match.')).toBeTruthy();
});

test('opens a support ticket and replies', async () => {
  const ticket = (messages, status = 'awaiting_support') => ({
    reference: 'TK-77',
    subject: 'Data not received',
    category: 'transaction',
    status,
    messages,
  });
  const first = {
    id: 1,
    fromStaff: false,
    body: 'I bought data but got nothing.',
    createdAt: '2026-12-24T10:00:00Z',
  };
  server(
    base({
      'GET /support/tickets': [200, { items: [] }],
      'POST /support/tickets': (init) => {
        expect(JSON.parse(init.body)).toEqual({
          category: 'transaction',
          subject: 'Data not received',
          message: 'I bought data but got nothing.',
        });
        return [201, { ticket: ticket([first]) }];
      },
      'GET /support/tickets/TK-77': [200, { ticket: ticket([first]) }],
      'POST /support/tickets/TK-77/messages': () => [
        201,
        {
          ticket: ticket([
            first,
            { id: 2, fromStaff: false, body: 'Any update?', createdAt: '2026-12-24T11:00:00Z' },
          ]),
        },
      ],
    }),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByRole('button', { name: /Support/ }));
  await fireEvent.press(await screen.findByTestId('new-ticket'));
  await fireEvent.press(await screen.findByTestId('ticket-send'));
  expect(await screen.findByText('Choose what it’s about')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('ticket-category'));
  await fireEvent.press(await screen.findByText('A purchase'));
  await fireEvent.changeText(screen.getByTestId('ticket-subject'), 'Data not received');
  await fireEvent.changeText(
    screen.getByTestId('ticket-message'),
    'I bought data but got nothing.',
  );
  await fireEvent.press(screen.getByTestId('ticket-send'));
  expect(await screen.findByText('I bought data but got nothing.')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('ticket-reply'), 'Any update?');
  await fireEvent.press(screen.getByTestId('ticket-reply-send'));
  expect(await screen.findByText('Any update?')).toBeTruthy();
});

test('requests account deletion with the password, after confirming', async () => {
  let deleted = false;
  jest
    .spyOn(Alert, 'alert')
    .mockImplementation((_t, _m, buttons) =>
      buttons.find((b) => b.style === 'destructive').onPress(),
    );
  server(
    base({
      'GET /auth/me': () => [
        200,
        { user: { ...USER, deletionRequestedAt: deleted ? '2026-12-24' : null } },
      ],
      'GET /profile': () => [
        200,
        {
          user: { ...USER, kycTier: 1, deletionRequestedAt: deleted ? '2026-12-24' : null },
          profile: {},
        },
      ],
      'POST /account/deletion': (init) => {
        expect(JSON.parse(init.body)).toEqual({ password: 'Secret123' });
        deleted = true;
        return [201, { status: 'pending' }];
      },
    }),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByRole('button', { name: /Settings/ }));
  await fireEvent.press(await screen.findByText('Profile'));
  await fireEvent.press(await screen.findByTestId('delete-start'));
  await fireEvent.changeText(screen.getByTestId('delete-password'), 'Secret123');
  await fireEvent.press(screen.getByTestId('delete-confirm'));
  expect(await screen.findByText('Cancel deletion request')).toBeTruthy();
  expect(deleted).toBe(true);
  Alert.alert.mockRestore();
});

test('maps website links to app screens', () => {
  expect(routeForLink('/app/transactions/NE-ABC123')).toEqual({
    screen: 'Transaction',
    params: { reference: 'NE-ABC123' },
  });
  expect(routeForLink('/app/support/TK-1?x=1')).toEqual({
    screen: 'Ticket',
    params: { reference: 'TK-1' },
  });
  expect(routeForLink('/app/wallet/')).toEqual({ screen: 'Wallet' });
  expect(routeForLink('/app/settings/verification')).toEqual({ screen: 'Kyc' });
  expect(routeForLink('/app/settings/developers')).toBeNull();
  expect(routeForLink('https://evil.example/app/wallet')).toBeNull();
  expect(routeForLink(null)).toBeNull();
});

test('reads typed dates of birth', () => {
  expect(toIsoDate('7/3/1990')).toBe('1990-03-07');
  expect(toIsoDate('31/02/1990')).toBeNull();
  expect(toIsoDate('1990-03-07')).toBeNull();
  expect(toIsoDate('01/01/2999')).toBeNull();
});
