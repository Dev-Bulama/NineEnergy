import request from 'supertest';
import { listOutbox, clearOutbox } from '../../../src/messaging/outbox.js';

/**
 * Browser-like test client: keeps cookies per path (like a real browser) and sends the
 * double-submit CSRF header automatically, unless told not to.
 */
export function browser(app) {
  const jar = new Map(); // name -> { value, path }
  const store = (res) => {
    for (const c of [res.headers['set-cookie'] || []].flat()) {
      const [pair, ...attrs] = c.split(';').map((s) => s.trim());
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq);
      const value = decodeURIComponent(pair.slice(eq + 1));
      const path = attrs.find((a) => a.toLowerCase().startsWith('path='))?.slice(5) || '/';
      const expired = attrs.some((a) => /^expires=Thu, 01 Jan 1970/i.test(a)) || value === '';
      if (expired) jar.delete(name);
      else jar.set(name, { value, path });
    }
    return res;
  };
  const cookieHeader = (url) =>
    [...jar.entries()]
      .filter(([, c]) => url.startsWith(c.path))
      .map(([n, c]) => `${n}=${encodeURIComponent(c.value)}`)
      .join('; ');

  const send = async (method, url, body, { csrf = true, headers = {} } = {}) => {
    let req = request(app)[method](url).set('Accept', 'application/json');
    const cookie = cookieHeader(url);
    if (cookie) req = req.set('Cookie', cookie);
    if (csrf && jar.get('nine_csrf')) req = req.set('X-CSRF-Token', jar.get('nine_csrf').value);
    for (const [k, v] of Object.entries(headers)) req = req.set(k, v);
    if (body !== undefined) req = req.send(body);
    return store(await req);
  };
  return {
    jar,
    get: (url, opts) => send('get', url, undefined, opts),
    post: (url, body = {}, opts) => send('post', url, body, opts),
    put: (url, body = {}, opts) => send('put', url, body, opts),
    patch: (url, body = {}, opts) => send('patch', url, body, opts),
    del: (url, opts) => send('delete', url, undefined, opts),
  };
}

/** Mobile client: bearer tokens, no cookies. */
export function mobile(app, { platform = 'android', deviceId = 'test-device-0001' } = {}) {
  const state = { accessToken: null, refreshToken: null, trust: null };
  const send = async (method, url, body) => {
    let req = request(app)
      [method](url)
      .set('Accept', 'application/json')
      .set('X-Client', 'mobile')
      .set('X-Platform', platform)
      .set('X-Device-Id', deviceId);
    if (state.accessToken) req = req.set('Authorization', `Bearer ${state.accessToken}`);
    if (state.trust) req = req.set('X-Device-Trust', state.trust);
    if (body !== undefined) req = req.send(body);
    const res = await req;
    if (res.body?.tokens) Object.assign(state, res.body.tokens);
    if (res.body?.deviceTrustToken) state.trust = res.body.deviceTrustToken;
    return res;
  };
  return {
    state,
    get: (url) => send('get', url),
    post: (url, body = {}) => send('post', url, body),
    put: (url, body = {}) => send('put', url, body),
    del: (url) => send('delete', url),
  };
}

export const lastCode = (to, template) => {
  const m = listOutbox({ to }).find((x) => !template || x.template === template);
  if (!m) throw new Error(`no ${template} message for ${to}`);
  return (m.text.match(/\b(\d{6})\b/) || [])[1];
};
export const lastMessage = (to, template) =>
  listOutbox({ to }).find((x) => x.template === template);
export { clearOutbox };

let seq = 0;
/** Unique signup payload. */
export function newUser(overrides = {}) {
  seq += 1;
  const n = String(Date.now() % 1e6).padStart(6, '0') + String(seq).padStart(2, '0');
  return {
    firstName: 'Test',
    lastName: 'User',
    email: `user${n}@example.com`,
    phone: `081${n}`,
    password: 'Passw0rd!x',
    acceptTerms: true,
    ...overrides,
  };
}
