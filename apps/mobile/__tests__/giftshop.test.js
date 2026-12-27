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
const ITEMS = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: '₦100 MTN airtime',
    description: null,
    kind: 'airtime',
    points: 3,
    image: null,
    inStock: true,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Power bank',
    description: '10,000mAh',
    kind: 'physical',
    points: 20,
    image: null,
    inStock: true,
  },
];

beforeEach(async () => {
  Keychain.__store.clear();
  await signedIn();
});

const open = async () => {
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByRole('button', { name: /Settings/ }));
  await fireEvent.press(await screen.findByText('Gift shop'));
};

test('shows points and claims an airtime gift; gifts out of reach say how many more', async () => {
  let balance = 5;
  let redemptions = [];
  server(
    base({
      'GET /gift-shop': () => [
        200,
        { enabled: true, balance, purchasesCounted: 5, items: ITEMS, redemptions },
      ],
      'POST /gift-shop/redeem': (init) => {
        const body = JSON.parse(init.body);
        expect(body).toEqual({ item: ITEMS[0].id, phone: '08011111111' });
        balance = 2;
        redemptions = [
          {
            reference: 'GFT-1',
            item: ITEMS[0].name,
            kind: 'airtime',
            points: 3,
            status: 'pending',
            createdAt: '2026-12-26T10:00:00Z',
          },
        ];
        return [201, redemptions[0]];
      },
    }),
  );
  await open();
  expect(await screen.findByTestId('gift-points')).toHaveTextContent('5');
  expect(screen.getByText('15 more needed')).toBeTruthy();
  await fireEvent.press(screen.getByTestId(`gift-claim-${ITEMS[0].id}`));
  await fireEvent.changeText(await screen.findByTestId('gift-phone'), '08011111111');
  await fireEvent.press(screen.getByTestId('gift-claim-submit'));
  await waitFor(() => expect(calls('POST /gift-shop/redeem')).toHaveLength(1));
  expect(await screen.findByText('Waiting for approval')).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId('gift-points')).toHaveTextContent('2'));
});

test('a physical gift is collected at the office: no delivery details', async () => {
  let asked;
  server(
    base({
      'GET /gift-shop': [
        200,
        {
          enabled: true,
          balance: 25,
          purchasesCounted: 25,
          items: ITEMS,
          redemptions: [],
          pickup: { address: '5 Office Road, Ikeja', hours: 'Mon–Fri 9am–5pm' },
        },
      ],
      'POST /gift-shop/redeem': (init) => {
        asked = JSON.parse(init.body);
        return [201, { reference: 'GFT-1', status: 'pending' }];
      },
    }),
  );
  await open();
  expect(await screen.findByTestId('gift-pickup')).toHaveTextContent(
    /collected at our office: 5 Office Road, Ikeja \(Mon–Fri 9am–5pm\)/,
  );
  await fireEvent.press(screen.getByTestId(`gift-claim-${ITEMS[1].id}`));
  expect(await screen.findByText('Collect it at our office')).toBeTruthy();
  expect(screen.queryByTestId('gift-address')).toBeNull();
  await fireEvent.press(screen.getByTestId('gift-claim-submit'));
  await waitFor(() => expect(asked).toEqual({ item: ITEMS[1].id, phone: expect.any(String) }));
});

test('a voucher from the team is claimed into gift points', async () => {
  const V = {
    id: '33333333-3333-4333-8333-333333333333',
    title: 'Thank you for 2026',
    message: 'A gift for being with us.',
    points: 500,
    claimBy: '2027-01-31',
  };
  const shop = (balance, vouchers) => ({
    enabled: true,
    balance,
    purchasesCounted: 2,
    items: ITEMS,
    vouchers,
    redemptions: [],
  });
  server(
    base({
      'GET /gift-shop': [200, shop(2, [V])],
      [`POST /gift-shop/vouchers/${V.id}/claim`]: [
        200,
        { points: 500, title: V.title, shop: shop(502, []) },
      ],
    }),
  );
  await open();
  expect(await screen.findByText('Thank you for 2026')).toBeTruthy();
  expect(screen.getByText('Claim by 31 Jan 2027')).toBeTruthy();
  await fireEvent.press(screen.getByTestId(`voucher-claim-${V.id}`));
  await waitFor(() => expect(screen.getByTestId('gift-points')).toHaveTextContent('502'));
  expect(screen.getByText('500 points added to your points')).toBeTruthy();
  expect(screen.queryByTestId(`voucher-claim-${V.id}`)).toBeNull();
});
