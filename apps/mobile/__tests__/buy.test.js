import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import { BOOT, USER, calls, client, server, signedIn } from './helpers';

const CATALOGUE = {
  categories: [
    {
      slug: 'airtime',
      name: 'Airtime',
      icon: 'smartphone',
      services: [
        {
          code: 'mtn',
          shortName: 'MTN',
          name: 'MTN Airtime',
          verify: 'none',
          minAmount: 5000,
          variations: [],
          fields: [
            { key: 'beneficiary', label: 'Phone number', type: 'phone', required: true },
            { key: 'amount', label: 'Amount', type: 'amount', required: true },
          ],
        },
        {
          code: 'airtel',
          shortName: 'Airtel',
          name: 'Airtel Airtime',
          verify: 'none',
          minAmount: 5000,
          variations: [],
          fields: [
            { key: 'beneficiary', label: 'Phone number', type: 'phone', required: true },
            { key: 'amount', label: 'Amount', type: 'amount', required: true },
          ],
        },
      ],
    },
    {
      slug: 'electricity-bill',
      name: 'Electricity',
      icon: 'zap',
      services: [
        {
          code: 'ikeja-electric',
          shortName: 'Ikeja Electric',
          name: 'Ikeja Electric',
          verify: 'meter',
          minAmount: 100000,
          variations: [
            { code: 'prepaid', name: 'Prepaid', fixedPrice: false, price: null },
            { code: 'postpaid', name: 'Postpaid', fixedPrice: false, price: null },
          ],
          fields: [
            { key: 'beneficiary', label: 'Meter number', type: 'meter', required: true },
            { key: 'variation', label: 'Meter type', type: 'variation', required: true },
            { key: 'amount', label: 'Amount', type: 'amount', required: true },
          ],
        },
      ],
    },
  ],
};

const quote = (amount, balance = 1_000_000) => [
  200,
  { quote: { amount, fee: 0, discount: 0, total: amount }, balance },
];

const TX = (over = {}) => ({
  reference: 'NE-ABC123',
  service: { code: 'mtn', shortName: 'MTN', category: 'airtime' },
  beneficiary: '08031234567',
  amount: 100_000,
  fee: 0,
  discount: 0,
  promoDiscount: 0,
  cashback: 0,
  total: 100_000,
  status: 'successful',
  createdAt: '2026-12-24T09:15:00Z',
  ...over,
});

const base = (extra = {}) => ({
  'GET /bootstrap': [200, BOOT],
  'GET /auth/me': [200, { user: USER }],
  'GET /dashboard': [200, { balance: 1_000_000, unread: 0, recent: [] }],
  'GET /catalogue': [200, CATALOGUE],
  'GET /beneficiaries': [200, { items: [] }],
  ...extra,
});

beforeEach(async () => {
  Keychain.__store.clear();
  await signedIn();
});

test('buys airtime: network, number, amount, PIN, receipt', async () => {
  server(
    base({
      'POST /purchases/quote': (init) => quote(JSON.parse(init.body).amount),
      'POST /purchases': (init) => {
        expect(init.headers['Idempotency-Key']).toMatch(/^m-/);
        expect(JSON.parse(init.body)).toEqual({
          service: 'airtel',
          beneficiary: '08031234567',
          amount: 100_000,
          pin: '2580',
        });
        return [
          201,
          {
            transaction: TX({
              service: { code: 'airtel', shortName: 'Airtel', category: 'airtime' },
            }),
            balance: 900_000,
          },
        ];
      },
      'GET /transactions/NE-ABC123': [
        200,
        {
          transaction: TX({
            service: { code: 'airtel', shortName: 'Airtel', category: 'airtime' },
          }),
        },
      ],
    }),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByLabelText('Buy Airtime'));
  // The number picks MTN; choosing Airtel by hand (a ported number) is kept.
  await fireEvent.changeText(await screen.findByTestId('buy-beneficiary'), '08031234567');
  expect(await screen.findByTestId('network-detected')).toBeTruthy();
  await fireEvent.press(await screen.findByRole('radio', { name: 'Airtel' }));
  expect(await screen.findByText('use MTN')).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: '₦1,000' }));
  const pay = await screen.findByText('Pay ₦1,000.00');
  await fireEvent.press(pay);
  for (const d of ['2', '5', '8', '0']) await fireEvent.press(screen.getByTestId(`pin-key-${d}`));
  expect(await screen.findByText('Payment successful')).toBeTruthy();
  expect(screen.getByText('NE-ABC123')).toBeTruthy();
  expect(calls('POST /purchases')).toHaveLength(2); // one quote + one purchase
});

test('the network follows the number as it is typed', async () => {
  server(base());
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByLabelText('Buy Airtime'));
  const input = await screen.findByTestId('buy-beneficiary');
  await fireEvent.changeText(input, '080');
  expect(await screen.findByTestId('network-detecting')).toBeTruthy();
  await fireEvent.changeText(input, '0802 123 4567');
  expect(await screen.findByText(/selected Airtel for you/)).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByRole('radio', { name: 'Airtel' })).toHaveProp('accessibilityState', {
      checked: true,
    }),
  );
  await fireEvent.changeText(input, '0803 123 4567');
  expect(await screen.findByText(/selected MTN for you/)).toBeTruthy();
  await fireEvent.changeText(input, '0800 123 4567');
  expect(await screen.findByText(/couldn’t tell the network/)).toBeTruthy();
});

test('electricity: verifies the meter, then shows the token', async () => {
  server(
    base({
      'POST /purchases/verify': (init) => {
        expect(JSON.parse(init.body)).toEqual({
          service: 'ikeja-electric',
          beneficiary: '45012345678',
          variation: 'prepaid',
        });
        return [
          200,
          { verification: { ok: true, customerName: 'ADA OBI', address: '1 Allen Avenue' } },
        ];
      },
      'POST /purchases/quote': (init) => quote(JSON.parse(init.body).amount),
      'POST /purchases': [201, { transaction: TX({ reference: 'NE-TOK1' }), balance: 0 }],
      'GET /transactions/NE-TOK1': [
        200,
        {
          transaction: TX({
            reference: 'NE-TOK1',
            service: {
              code: 'ikeja-electric',
              shortName: 'Ikeja Electric',
              category: 'electricity-bill',
            },
            beneficiary: '45012345678',
            amount: 500_000,
            total: 500_000,
            units: '52.3',
            secrets: { token: '12345678901234567890' },
          }),
        },
      ],
    }),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByLabelText('Buy Electricity'));
  await fireEvent.press(await screen.findByTestId('buy-variation'));
  await fireEvent.press(await screen.findByRole('radio', { name: 'Prepaid' }));
  await fireEvent.changeText(screen.getByTestId('buy-beneficiary'), '45012345678');
  await fireEvent.press(screen.getByRole('radio', { name: '₦5,000' }));
  await fireEvent.press(screen.getByText('Verify meter'));
  expect(await screen.findByText('ADA OBI')).toBeTruthy();
  await fireEvent.press(await screen.findByText('Pay ₦5,000.00'));
  for (const d of ['2', '5', '8', '0']) await fireEvent.press(screen.getByTestId(`pin-key-${d}`));
  expect(await screen.findByTestId('receipt-token')).toHaveTextContent('1234-5678-9012-3456-7890');
  expect(screen.getByText('52.3 units')).toBeTruthy();
});

test('not enough in the wallet: payment is blocked with a way to fund', async () => {
  server(base({ 'POST /purchases/quote': (init) => quote(JSON.parse(init.body).amount, 50_000) }));
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByLabelText('Buy Airtime'));
  await fireEvent.changeText(await screen.findByTestId('buy-beneficiary'), '08031234567');
  await fireEvent.press(screen.getByRole('radio', { name: '₦1,000' }));
  expect(await screen.findByText('Not enough in your wallet')).toBeTruthy();
  expect(screen.getByTestId('buy-continue')).toBeDisabled();
});

test('a wrong PIN shows the error and lets the customer try again', async () => {
  let tries = 0;
  server(
    base({
      'POST /purchases/quote': (init) => quote(JSON.parse(init.body).amount),
      'POST /purchases': () => {
        tries += 1;
        return [400, { error: { code: 'PIN_INVALID', message: 'Incorrect PIN. 2 tries left.' } }];
      },
    }),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByLabelText('Buy Airtime'));
  await fireEvent.changeText(await screen.findByTestId('buy-beneficiary'), '08031234567');
  await fireEvent.press(screen.getByRole('radio', { name: '₦500' }));
  await fireEvent.press(await screen.findByText('Pay ₦500.00'));
  for (const d of ['1', '1', '1', '2']) await fireEvent.press(screen.getByTestId(`pin-key-${d}`));
  expect(await screen.findByText('Incorrect PIN. 2 tries left.')).toBeTruthy();
  expect(tries).toBe(1);
  expect(screen.getByLabelText('0 of 4 digits entered')).toBeTruthy();
});

test('customers without a PIN set one first', async () => {
  let me = { ...USER, hasPin: false };
  server(
    base({
      'GET /auth/me': () => [200, { user: me }],
      'POST /purchases/quote': (init) => quote(JSON.parse(init.body).amount),
      'POST /account/pin': (init) => {
        expect(JSON.parse(init.body)).toEqual({ pin: '2580', password: 'secret123' });
        me = { ...USER, hasPin: true };
        return [201, { hasPin: true }];
      },
    }),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByLabelText('Buy Airtime'));
  await fireEvent.changeText(await screen.findByTestId('buy-beneficiary'), '08031234567');
  await fireEvent.press(screen.getByRole('radio', { name: '₦500' }));
  await fireEvent.press(await screen.findByText('Pay ₦500.00'));
  await fireEvent.press(await screen.findByText('Set PIN'));
  await fireEvent.changeText(await screen.findByTestId('pin-new'), '1234');
  await fireEvent.changeText(screen.getByTestId('pin-confirm'), '1234');
  await fireEvent.changeText(screen.getByTestId('pin-password'), 'secret123');
  await fireEvent.press(screen.getByTestId('pin-save'));
  expect(await screen.findByText('Choose a less predictable PIN')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('pin-new'), '2580');
  await fireEvent.changeText(screen.getByTestId('pin-confirm'), '2580');
  await fireEvent.press(screen.getByTestId('pin-save'));
  await waitFor(() => expect(calls('POST /account/pin')).toHaveLength(1));
  expect(await screen.findByText('Pay ₦500.00')).toBeTruthy();
});

test('gas shows coming soon and joins the waitlist', async () => {
  server(
    base({
      'GET /waitlist/me': [200, { products: [] }],
      'POST /waitlist': (init) => {
        expect(JSON.parse(init.body)).toEqual({ product: 'gas' });
        return [201, { ok: true, product: 'gas' }];
      },
    }),
  );
  await render(<App client={client()} />);
  // Gas is on the More page (three dots), not the home tiles.
  expect(await screen.findByLabelText('Buy Airtime')).toBeTruthy();
  expect(screen.queryByLabelText('Buy Gas')).toBeNull();
  await fireEvent.press(screen.getByLabelText('More services'));
  // Only live services show; gas waits behind "More".
  expect(await screen.findByTestId('services-more')).toBeTruthy();
  expect(screen.queryByText('Cooking gas delivery')).toBeNull();
  await fireEvent.press(screen.getByTestId('services-more'));
  expect(await screen.findByText('Coming soon')).toBeTruthy();
  await fireEvent.press(await screen.findByText('Cooking gas delivery'));
  await fireEvent.press(await screen.findByText('Tell me when it launches'));
  expect(await screen.findByText('You’re on the list')).toBeTruthy();
});

test('the Exam PINs tile opens WAEC result checker PINs', async () => {
  const education = {
    slug: 'education',
    name: 'Exam PINs',
    icon: 'graduation-cap',
    services: [
      {
        code: 'waec',
        shortName: 'WAEC Result Checker PIN',
        name: 'WAEC Result Checker PIN',
        verify: 'none',
        minAmount: null,
        variations: [
          { code: 'waecdirect', name: 'WAEC Result Checker PIN', fixedPrice: true, price: 90000 },
        ],
        fields: [
          { key: 'variation', label: 'Product', type: 'variation', required: true },
          { key: 'quantity', label: 'Quantity', type: 'quantity', required: true },
          { key: 'beneficiary', label: 'Phone number', type: 'phone', required: true },
        ],
      },
    ],
  };
  server(
    base({
      'GET /catalogue': [200, { categories: [...CATALOGUE.categories, education] }],
    }),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByLabelText('Exam PINs'));
  expect((await screen.findAllByText('WAEC Result Checker PIN')).length).toBeGreaterThan(0);
  expect(await screen.findByText('Quantity')).toBeTruthy();
});

test('NECO PINs are listed as coming soon and join the waitlist', async () => {
  server(
    base({
      'GET /waitlist/me': [200, { products: [] }],
      'POST /waitlist': (init) => {
        expect(JSON.parse(init.body)).toEqual({ product: 'neco' });
        return [201, { ok: true, product: 'neco' }];
      },
    }),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByLabelText('More services'));
  expect(await screen.findByText(/cable TV and exam PINs/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('services-more'));
  await fireEvent.press(await screen.findByText('NECO PINs'));
  expect(await screen.findByText('NECO result checker PINs')).toBeTruthy();
  await fireEvent.press(await screen.findByText('Tell me when it launches'));
  expect(await screen.findByText('You’re on the list')).toBeTruthy();
});
