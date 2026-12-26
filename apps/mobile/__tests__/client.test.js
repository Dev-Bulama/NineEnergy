import * as Keychain from 'react-native-keychain';
import { api, onApiEvent, ApiError } from '../src/api/client';
import { setTokens, getTokens } from '../src/auth/storage';

const json = (status, body) => ({
  ok: status < 400,
  status,
  text: async () => JSON.stringify(body),
});

beforeEach(() => {
  Keychain.__store.clear();
  global.fetch = jest.fn();
});

test('sends the mobile headers and the access token', async () => {
  await setTokens({ accessToken: 'acc1', refreshToken: 'ref1' });
  fetch.mockResolvedValueOnce(json(200, { ok: true }));
  await api('/auth/me');
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe('http://localhost:4000/api/v1/auth/me');
  expect(init.headers).toMatchObject({
    'X-Client': 'mobile',
    'X-Platform': 'ios',
    'X-App-Platform': 'ios',
    'X-App-Version': '1.0.0',
    Authorization: 'Bearer acc1',
  });
  expect(init.headers['X-Device-Id']).toMatch(/^[A-Za-z0-9]{32}$/);
});

test('refreshes an expired access token once and retries', async () => {
  await setTokens({ accessToken: 'old', refreshToken: 'ref1' });
  fetch
    .mockResolvedValueOnce(json(401, { error: { code: 'UNAUTHENTICATED', message: 'x' } }))
    .mockResolvedValueOnce(json(200, { tokens: { accessToken: 'new', refreshToken: 'ref2' } }))
    .mockResolvedValueOnce(json(200, { user: { firstName: 'Ada' } }));
  const r = await api('/auth/me');
  expect(r.user.firstName).toBe('Ada');
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ refreshToken: 'ref1' });
  expect(fetch.mock.calls[2][1].headers.Authorization).toBe('Bearer new');
  expect(await getTokens()).toEqual({ accessToken: 'new', refreshToken: 'ref2' });
});

test('a refused refresh signs the user out', async () => {
  await setTokens({ accessToken: 'old', refreshToken: 'ref1' });
  const events = [];
  const off = onApiEvent((e) => events.push(e.type));
  fetch
    .mockResolvedValueOnce(json(401, { error: { code: 'UNAUTHENTICATED' } }))
    .mockResolvedValueOnce(json(401, { error: { code: 'SESSION_EXPIRED' } }))
    .mockResolvedValueOnce(json(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }));
  await expect(api('/auth/me')).rejects.toBeInstanceOf(ApiError);
  expect(events).toContain('signedOut');
  expect(await getTokens()).toBeNull();
  off();
});

test('426 and maintenance replies raise app events', async () => {
  const events = [];
  const off = onApiEvent((e) => events.push(e));
  fetch
    .mockResolvedValueOnce(
      json(426, { error: { code: 'UPGRADE_REQUIRED', message: 'Update', minVersion: '1.2.0' } }),
    )
    .mockResolvedValueOnce(json(503, { error: { code: 'MAINTENANCE', message: 'Back soon' } }));
  await expect(api('/catalogue', { auth: false })).rejects.toMatchObject({ status: 426 });
  await expect(api('/catalogue', { auth: false })).rejects.toMatchObject({ code: 'MAINTENANCE' });
  expect(events).toEqual([
    { type: 'upgrade', minVersion: '1.2.0', message: 'Update' },
    { type: 'maintenance', message: 'Back soon' },
  ]);
  off();
});

test('no connection becomes a NETWORK error', async () => {
  fetch.mockRejectedValueOnce(new TypeError('Network request failed'));
  await expect(api('/bootstrap', { auth: false })).rejects.toMatchObject({
    status: 0,
    code: 'NETWORK',
  });
});

test('API field errors are kept', async () => {
  fetch.mockResolvedValueOnce(
    json(422, { error: { code: 'VALIDATION', message: 'Check', fields: { email: 'Taken' } } }),
  );
  await expect(
    api('/auth/signup', { method: 'POST', body: {}, auth: false }),
  ).rejects.toMatchObject({
    fields: { email: 'Taken' },
  });
});

test('field errors in the server’s details are kept', async () => {
  fetch.mockResolvedValueOnce(
    json(422, {
      error: { code: 'VALIDATION_ERROR', message: 'Check', details: { fields: { phone: 'Bad' } } },
    }),
  );
  await expect(
    api('/auth/signup', { method: 'POST', body: {}, auth: false }),
  ).rejects.toMatchObject({ fields: { phone: 'Bad' } });
});
