import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import { BOOT, USER, client, server, signedIn } from './helpers';

const STARS = (over = {}) => ({
  enabled: true,
  minFunding: 100_000,
  termsUrl: 'https://example.com/terms',
  permitNumber: 'TEST-1',
  steps: 15,
  stars: ['gold', 'gold', 'gold', 'gold', 'gold'],
  canEnter: true,
  draw: {
    id: 'd1',
    title: 'January draw',
    prize: 'A power bank',
    winners: 1,
    closesAt: '2027-01-31T12:00:00Z',
    status: 'open',
  },
  entries: [],
  ...over,
});
const base = (features, extra = {}) => ({
  'GET /bootstrap': [200, { ...BOOT, features, chat: { url: null } }],
  'GET /auth/me': [200, { user: USER }],
  'GET /dashboard': [200, { balance: 250_000, unread: 0, recent: [] }],
  'GET /catalogue': [200, { categories: [] }],
  ...extra,
});

beforeEach(async () => {
  Keychain.__store.clear();
  await signedIn();
});

test('all five gold: post an entry and the stars start again', async () => {
  let entered = false;
  server(
    base(
      { goldStars: true },
      {
        'GET /stars': [200, STARS()],
        'POST /stars/enter': () => {
          entered = true;
          return [
            201,
            {
              id: 'e1',
              stars: STARS({
                steps: 0,
                stars: ['blank', 'blank', 'blank', 'blank', 'blank'],
                canEnter: false,
                entries: [
                  { id: 'e1', draw: 'January draw', at: '2027-01-02T10:00:00Z', result: 'waiting' },
                ],
              }),
            },
          ];
        },
      },
    ),
  );
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByRole('button', { name: /Settings/ }));
  await fireEvent.press(await screen.findByText('Gold Stars'));
  expect(await screen.findByTestId('stars-progress')).toHaveTextContent('All five stars are gold!');
  expect(screen.getByTestId('star-5-gold')).toBeTruthy();
  // The buttons have visible labels (they once rendered blank).
  expect(screen.getByTestId('stars-enter')).toHaveTextContent('Post my entry');
  expect(screen.getByRole('button', { name: 'Top up wallet' })).toHaveTextContent('Top up wallet');
  await fireEvent.press(screen.getByTestId('stars-enter'));
  expect(await screen.findByText('You’re in the draw. Your stars start again.')).toBeTruthy();
  expect(entered).toBe(true);
  expect(screen.getByTestId('star-1-blank')).toBeTruthy();
  expect(screen.getByText(/Waiting for the draw/)).toBeTruthy();
});

test('switched off: no Gold Stars in Settings', async () => {
  server(base({}));
  await render(<App client={client()} />);
  await fireEvent.press(await screen.findByRole('button', { name: /Settings/ }));
  expect(await screen.findByText('Gift shop')).toBeTruthy();
  expect(screen.queryByText('Gold Stars')).toBeNull();
});

test('home screen: Gold Stars progress card opens the Gold Stars screen', async () => {
  server(
    base(
      { goldStars: true },
      {
        'GET /stars': [
          200,
          STARS({
            steps: 7,
            stars: ['blue', 'blue', 'black', 'black', 'black'],
            canEnter: false,
          }),
        ],
      },
    ),
  );
  await render(<App client={client()} />);
  const card = await screen.findByTestId('home-gold-stars');
  expect(card).toHaveTextContent(/7 of 15 · 8 more ₦1,000(\.00)?\+ top-ups to the draw/);
  expect(screen.getByTestId('home-star-1-blue')).toBeTruthy();
  expect(screen.getByTestId('home-star-5-black')).toBeTruthy();
  await fireEvent.press(card);
  expect(await screen.findByTestId('stars-progress')).toHaveTextContent(/^7 of 15 steps/);
});

test('home screen: no Gold Stars card while it is switched off', async () => {
  server(base({}));
  await render(<App client={client()} />);
  expect(await screen.findByTestId('wallet-balance')).toBeTruthy();
  expect(screen.queryByTestId('home-gold-stars')).toBeNull();
});
