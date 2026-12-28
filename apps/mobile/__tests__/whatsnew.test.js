import { Linking } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import { BOOT, USER, client, server, signedIn } from './helpers';

const POST = (slug, over = {}) => ({
  slug,
  title: `Post ${slug}`,
  excerpt: 'Five ways to make your units last longer.',
  category: 'Tips',
  cover: null,
  author: 'The Nine Energy team',
  publishedAt: new Date().toISOString(),
  ...over,
});
const base = (posts) => ({
  'GET /bootstrap': [200, { ...BOOT, chat: { url: null } }],
  'GET /auth/me': [200, { user: USER }],
  'GET /dashboard': [200, { balance: 250_000, unread: 0, recent: [] }],
  'GET /catalogue': [200, { categories: [] }],
  'GET /blog': [200, { items: posts, page: 1, pages: 1, total: posts.length, categories: [] }],
});

beforeEach(async () => {
  Keychain.__store.clear();
  await signedIn();
});

test('home shows the latest post; What’s new lists them and opens them on the website', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  server(base([POST('save-power'), POST('older', { publishedAt: '2026-01-01T09:00:00Z' })]));
  await render(<App client={client()} />);
  expect(await screen.findByTestId('post-save-power')).toBeTruthy();
  expect(screen.getByText('New')).toBeTruthy(); // published this week

  await fireEvent.press(screen.getByLabelText('See all: What’s new'));
  expect(await screen.findByTestId('post-older')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('post-older'));
  expect(open).toHaveBeenCalledWith('http://localhost:4000/blog/older');
  await fireEvent.press(screen.getByTestId('blog-all'));
  expect(open).toHaveBeenCalledWith('http://localhost:4000/blog');
  open.mockRestore();
});

test('no posts: nothing on home', async () => {
  server(base([]));
  await render(<App client={client()} />);
  expect(await screen.findByTestId('wallet-balance')).toBeTruthy();
  expect(screen.queryByText('What’s new')).toBeNull();
});
