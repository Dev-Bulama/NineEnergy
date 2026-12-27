import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import { BOOT, USER, client, server, signedIn } from './helpers';

const base = (extra = {}) => ({
  'GET /bootstrap': [200, { ...BOOT, features: { withdrawals: true }, chat: { url: null } }],
  'GET /auth/me': [200, { user: USER }],
  'GET /dashboard': [200, { balance: 250_000, unread: 0, recent: [] }],
  'GET /catalogue': [200, { categories: [] }],
  ...extra,
});
const SUMMARY = (over = {}) => ({
  enabled: true,
  fee: 5_000,
  min: 100_000,
  maxPerDay: 5_000_000,
  earned: 500_000,
  withdrawn: 0,
  balance: 900_000,
  available: 500_000,
  items: [],
  ...over,
});

beforeEach(async () => {
  Keychain.__store.clear();
  await signedIn();
});

test('withdraws earnings: bank, account name, amount, PIN', async () => {
  let asked;
  server(
    base({
      'GET /withdrawals': () =>
        asked
          ? [
              200,
              SUMMARY({
                available: 195_000,
                items: [
                  {
                    id: 'WDR-1',
                    amount: 300_000,
                    fee: 5_000,
                    bankName: 'Guaranty Trust Bank',
                    accountNumber: '******6789',
                    status: 'pending',
                    createdAt: '2026-12-25T10:00:00Z',
                  },
                ],
              }),
            ]
          : [200, SUMMARY()],
      'GET /withdrawals/banks': [200, { items: [{ code: '058', name: 'Guaranty Trust Bank' }] }],
      'POST /withdrawals/resolve': [
        200,
        {
          bankCode: '058',
          bankName: 'Guaranty Trust Bank',
          accountNumber: '0123456789',
          accountName: 'ADA OBI',
        },
      ],
      'POST /withdrawals': (init) => {
        asked = JSON.parse(init.body);
        return [
          201,
          {
            id: 'WDR-1',
            amount: 300_000,
            fee: 5_000,
            bankName: 'Guaranty Trust Bank',
            status: 'pending',
          },
        ];
      },
    }),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByRole('button', { name: /Settings/ }));
  await fireEvent.press(await screen.findByText('Withdraw earnings'));
  expect(await screen.findByTestId('withdrawable')).toHaveTextContent('₦4,950.00');
  await fireEvent.press(await screen.findByTestId('bank'));
  await fireEvent.press(await screen.findByText('Guaranty Trust Bank'));
  await fireEvent.changeText(screen.getByTestId('account-number'), '0123456789');
  expect(await screen.findByText('ADA OBI')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('withdraw-amount'), '3000');
  expect(screen.getByText('₦3,050.00 leaves your wallet, including the fee')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('withdraw-submit'));
  for (const d of ['2', '5', '8', '0']) await fireEvent.press(screen.getByTestId(`pin-key-${d}`));
  expect(await screen.findByText(/Request sent: ₦3,000.00 to Guaranty Trust Bank/)).toBeTruthy();
  expect(asked).toEqual({
    bankCode: '058',
    accountNumber: '0123456789',
    amount: 300_000,
    pin: '2580',
  });
  expect(await screen.findByText(/Waiting for approval/)).toBeTruthy();
});

test('explains when there are no earnings to withdraw yet', async () => {
  server(base({ 'GET /withdrawals': [200, SUMMARY({ earned: 0, available: 0 })] }));
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByRole('button', { name: /Settings/ }));
  await fireEvent.press(await screen.findByText('Withdraw earnings'));
  expect(
    await screen.findByText('You need at least ₦1,050.00 in earnings to withdraw.'),
  ).toBeTruthy();
});

test('switched off: no withdraw link in Settings or on the wallet', async () => {
  server({ ...base(), 'GET /bootstrap': [200, { ...BOOT, chat: { url: null } }] });
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByRole('button', { name: /Settings/ }));
  expect(await screen.findByText('Wallet')).toBeTruthy();
  expect(screen.queryByText('Withdraw earnings')).toBeNull();
});
