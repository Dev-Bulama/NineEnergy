import * as Keychain from 'react-native-keychain';
import { QueryClient } from '@tanstack/react-query';

export const json = (status, body) => ({
  ok: status < 400,
  status,
  text: async () => JSON.stringify(body),
});

export const BOOT = {
  maintenance: false,
  minAppVersion: { ios: '1.0.0', android: '1.0.0' },
  features: {},
};

export const USER = {
  firstName: 'Ada',
  lastName: 'Obi',
  email: 'ada@example.com',
  phone: '+2348012345678',
  customerId: 'NE-100200',
  needsVerification: false,
  hasPin: true,
  verificationRequired: { email: true, phone: false },
};

/** Route fetch by "METHOD /path"; handlers return [status, body] or are [status, body]. */
export function server(routes) {
  global.fetch = jest.fn(async (url, init = {}) => {
    const path = url.replace('http://localhost:4000/api/v1', '');
    const key = `${init.method || 'GET'} ${path}`;
    const h = routes[key] ?? routes[`${init.method || 'GET'} ${path.split('?')[0]}`];
    if (!h) return json(404, { error: { code: 'NOT_FOUND', message: key } });
    const [status, body] = typeof h === 'function' ? h(init) : h;
    return json(status, body);
  });
  return global.fetch;
}

export const calls = (key) =>
  fetch.mock.calls.filter(([u, i = {}]) =>
    `${i.method || 'GET'} ${u.replace('http://localhost:4000/api/v1', '')}`.startsWith(key),
  );

export const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });

export async function signedIn() {
  await Keychain.setGenericPassword(
    'tokens',
    JSON.stringify({ accessToken: 'a', refreshToken: 'r' }),
    {
      service: 'com.thenineenergy.app.tokens',
    },
  );
}
