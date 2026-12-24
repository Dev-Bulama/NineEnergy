import crypto from 'node:crypto';
import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { createUser } from '../../src/auth/users.js';
import { notify } from '../../src/notifications/index.js';
import { sendPush, resetFcmTokenCache } from '../../src/messaging/push.js';
import { saveIntegration } from '../../src/integrations/store.js';
import { listOutbox, clearOutbox } from '../../src/messaging/outbox.js';
import { browser, mobile, newUser } from './helpers/client.js';
import { A, fixtures } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { staff } = fixtures(db, app);
const TOKEN = 'fcm-token-' + 'x'.repeat(40);

async function phoneUser({
  deviceId = `dev-${crypto.randomBytes(5).toString('hex')}`,
  platform = 'android',
} = {}) {
  const u = newUser();
  const id = await createUser(db, { ...u, phone: '+234' + u.phone.slice(1), verified: true });
  const m = mobile(app, { platform, deviceId });
  const r = await m.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
  expect(r.status).toBe(200);
  return { m, id, deviceId, ...u };
}
const pushes = (userId) => listOutbox({ to: String(userId), channel: 'push' });

beforeEach(() => clearOutbox());

describe('push notifications', () => {
  it('registers a token and pushes purchase notifications to the phone', async () => {
    const p = await phoneUser();
    expect(
      (await p.m.put(`${A}/account/push-token`, { token: TOKEN + '1', platform: 'android' }))
        .status,
    ).toBe(204);
    await notify(db, p.id, {
      category: 'transactions',
      type: 't',
      title: 'Token ready',
      body: 'Your token is ready.',
      link: '/app/transactions/NE-1',
    });
    const [msg] = pushes(p.id);
    expect(msg).toMatchObject({
      text: 'Token ready\nYour token is ready.',
      link: '/app/transactions/NE-1',
      platform: 'android',
    });
    // The log row is written in the background: wait for it.
    let log;
    for (let i = 0; i < 40 && !log; i++) {
      log = await db('message_log').where({ channel: 'push' }).orderBy('id', 'desc').first();
      if (!log) await new Promise((r) => setTimeout(r, 50));
    }
    expect(log.status).toBe('captured');
    expect(log.recipient).not.toContain(TOKEN); // only the platform and the token's last characters
  });

  it('follows the preferences: offers are off by default, security always goes', async () => {
    const p = await phoneUser();
    await p.m.put(`${A}/account/push-token`, { token: TOKEN + '2', platform: 'android' });
    await notify(db, p.id, {
      category: 'promotions',
      type: 'p',
      title: 'Deal',
      body: 'Cheap data',
    });
    expect(pushes(p.id)).toHaveLength(0);
    await notify(
      db,
      p.id,
      { category: 'security', type: 's', title: 'New sign-in', body: 'Was it you?' },
      { always: true },
    );
    expect(pushes(p.id)).toHaveLength(1);
    await notify(
      db,
      p.id,
      { category: 'transactions', type: 't', title: 'Quiet', body: 'In-app only' },
      { push: false },
    );
    expect(pushes(p.id)).toHaveLength(1);
  });

  it('stops after signing out, and the token moves with the phone to the next account', async () => {
    const deviceId = 'shared-phone-0001';
    const a = await phoneUser({ deviceId });
    await a.m.put(`${A}/account/push-token`, { token: TOKEN + '3', platform: 'android' });
    expect((await a.m.post(`${A}/auth/logout`)).status).toBe(204);
    await notify(db, a.id, { category: 'transactions', type: 't', title: 'x', body: 'y' });
    expect(pushes(a.id)).toHaveLength(0);

    const a2 = await phoneUser({ deviceId: 'phone-a-second' });
    await a2.m.put(`${A}/account/push-token`, { token: TOKEN + '4', platform: 'android' });
    const b = await phoneUser({ deviceId: 'phone-b-first' });
    await b.m.put(`${A}/account/push-token`, { token: TOKEN + '4', platform: 'android' });
    await notify(db, a2.id, { category: 'transactions', type: 't', title: 'x', body: 'y' });
    expect(pushes(a2.id)).toHaveLength(0);
  });

  it('a revoked session gets no pushes; removing the token works', async () => {
    const p = await phoneUser();
    await p.m.put(`${A}/account/push-token`, { token: TOKEN + '5', platform: 'android' });
    await db('refresh_tokens').where({ user_id: p.id }).update({ revoked_at: new Date() });
    await notify(db, p.id, { category: 'transactions', type: 't', title: 'x', body: 'y' });
    expect(pushes(p.id)).toHaveLength(0);

    const q = await phoneUser();
    await q.m.put(`${A}/account/push-token`, { token: TOKEN + '6', platform: 'android' });
    expect((await q.m.del(`${A}/account/push-token`)).status).toBe(204);
    await notify(db, q.id, { category: 'transactions', type: 't', title: 'x', body: 'y' });
    expect(pushes(q.id)).toHaveLength(0);
  });

  it('refuses tokens from the website and bad tokens', async () => {
    const u = newUser();
    await createUser(db, { ...u, phone: '+234' + u.phone.slice(1), verified: true });
    const c = browser(app);
    await c.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    const r = await c.put(`${A}/account/push-token`, { token: TOKEN, platform: 'android' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('DEVICE_REQUIRED');
    const p = await phoneUser();
    expect(
      (await p.m.put(`${A}/account/push-token`, { token: 'short', platform: 'android' })).status,
    ).toBe(422);
    expect(
      (await p.m.put(`${A}/account/push-token`, { token: `${TOKEN}<script>`, platform: 'android' }))
        .status,
    ).toBe(422);
  });

  it('sends through Firebase with the saved service account, and drops tokens Google rejects', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const sa = {
      type: 'service_account',
      project_id: 'nine-test',
      client_email: 'push@nine-test.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    };
    await saveIntegration(
      db,
      'fcm',
      { enabled: true, mode: 'live', secrets: { serviceAccount: JSON.stringify(sa) } },
      null,
    );
    resetFcmTokenCache();
    const p = await phoneUser();
    await p.m.put(`${A}/account/push-token`, { token: TOKEN + '7', platform: 'android' });
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, init });
      if (url.startsWith('https://oauth2.googleapis.com'))
        return new Response(JSON.stringify({ access_token: 'ya29.test' }), { status: 200 });
      return calls.length === 2
        ? new Response('{}', { status: 200 })
        : new Response(
            JSON.stringify({
              error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] },
            }),
            { status: 404 },
          );
    };
    const n = {
      id: 9,
      title: 'Wallet funded',
      body: '₦5,000 added',
      link: '/app/wallet',
      category: 'wallet',
    };
    expect(await sendPush(db, p.id, n, { fetchImpl, mode: 'live' })).toEqual({ sent: 1 });
    // A signed JWT is exchanged for an access token…
    const assertion = new URLSearchParams(calls[0].init.body).get('assertion');
    const [, payload] = assertion.split('.');
    expect(JSON.parse(Buffer.from(payload, 'base64url'))).toMatchObject({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
    });
    // …and the message goes to this project with the link for the app.
    expect(calls[1].url).toBe('https://fcm.googleapis.com/v1/projects/nine-test/messages:send');
    expect(calls[1].init.headers.Authorization).toBe('Bearer ya29.test');
    expect(JSON.parse(calls[1].init.body).message).toMatchObject({
      token: TOKEN + '7',
      notification: { title: 'Wallet funded', body: '₦5,000 added' },
      data: { link: '/app/wallet', category: 'wallet', id: '9' },
      android: { notification: { channel_id: 'account' } },
    });
    // Google says the app was uninstalled: the token is dropped.
    expect(await sendPush(db, p.id, n, { fetchImpl, mode: 'live' })).toEqual({ sent: 0 });
    const d = await db('user_devices').where({ user_id: p.id }).first('push_token');
    expect(d.push_token).toBeNull();
    await saveIntegration(db, 'fcm', { enabled: false, mode: 'live', secrets: {} }, null);
  });

  it('admins can only save a valid Firebase service-account file', async () => {
    const s = await staff(['super_admin']);
    const put = (serviceAccount) =>
      s.c.put(`${A}/admin/integrations/fcm`, {
        enabled: true,
        mode: 'live',
        secrets: { serviceAccount },
      });
    const bad = await put('{"type":"service_account"}');
    expect(bad.status).toBe(422);
    expect(bad.body.error.details.fields.serviceAccount).toMatch(/project_id/);
    const list = await s.c.get(`${A}/admin/integrations`);
    expect(list.body.items.find((i) => i.provider === 'fcm')).toMatchObject({
      label: 'Android push (Firebase)',
    });
  });

  it('serves app-link files only once they are configured', async () => {
    const c = browser(app);
    expect((await c.get('/.well-known/assetlinks.json')).status).toBe(404);
    expect((await c.get('/.well-known/apple-app-site-association')).status).toBe(404);
  });
});
