import { describe, it, expect, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { relyingParty } from '../../src/auth/passkeys.js';
import { browser, mobile } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';
import { softAuthenticator } from './helpers/softAuthenticator.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff } = fixtures(db, app);
const { rpID, origins } = relyingParty();
const origin = origins[0];

afterAll(async () => {
  await db.destroy();
});

/** Signs in a customer, adds a software passkey, returns both. */
async function withPasskey(u) {
  const device = softAuthenticator({ rpID, origin });
  const opts = await u.c.post(`${A}/account/passkeys/options`, { password: u.password });
  expect(opts.status).toBe(200);
  const add = await u.c.post(`${A}/account/passkeys`, {
    name: 'Test phone',
    response: device.create(opts.body),
  });
  expect(add.status).toBe(201);
  return { device, passkey: add.body.passkey };
}

async function passkeyLogin(device, c = browser(app), over = {}) {
  await c.get(`${A}/auth/csrf`);
  const opts = await c.post(`${A}/auth/passkey/options`);
  expect(opts.status).toBe(200);
  expect(opts.body.allowCredentials || []).toEqual([]);
  return {
    c,
    res: await c.post(`${A}/auth/passkey/login`, { response: device.get(opts.body, over) }),
    opts: opts.body,
  };
}

describe('passkeys', () => {
  it('adds a passkey after the password, then signs in with it, skipping two-step sign-in', async () => {
    const u = await customer({ balance: 0 });
    // Wrong password: no options.
    const bad = await u.c.post(`${A}/account/passkeys/options`, { password: 'nope-nope' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.fields.password).toBeTruthy();

    const { device, passkey } = await withPasskey(u);
    expect(passkey).toMatchObject({ name: 'Test phone', synced: false, lastUsedAt: null });
    const list = await u.c.get(`${A}/account/passkeys`);
    expect(list.body.items.map((p) => p.id)).toEqual([passkey.id]);
    expect(JSON.stringify(list.body)).not.toContain('public_key');
    expect(
      await db('audit_logs').where({ action: 'account.passkey_add', actor_id: u.id }),
    ).toHaveLength(1);

    // Two-step sign-in by SMS is on; the passkey counts as both steps.
    await db('users').where({ id: u.id }).update({ two_factor_method: 'sms' });
    const { c, res } = await passkeyLogin(device);
    expect(res.status).toBe(200);
    expect(res.body.mfaRequired).toBeUndefined();
    expect(res.body.user.email).toBe(u.email);
    expect((await c.get(`${A}/auth/me`)).body.user.email).toBe(u.email);
    const row = await db('passkeys').where({ public_id: passkey.id }).first();
    expect(row.last_used_at).not.toBeNull();
    expect(Number(row.counter)).toBeGreaterThan(0);

    // The app gets tokens in the body, as with a password.
    const m = await passkeyLogin(device, mobile(app));
    expect(m.res.status).toBe(200);
    expect(m.res.body.tokens?.accessToken).toBeTruthy();
  });

  it('refuses replayed challenges, unverified users, other origins and unknown passkeys', async () => {
    const u = await customer({ balance: 0 });
    const { device } = await withPasskey(u);

    // The same signed response can't be used twice.
    const first = await passkeyLogin(device);
    expect(first.res.status).toBe(200);
    const again = await browser(app).post(`${A}/auth/passkey/login`, {
      response: device.get(first.opts),
    });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('PASSKEY_FAILED');

    // Fingerprint/face/PIN not checked by the device: refused.
    const noUv = await passkeyLogin(device, browser(app), { userVerified: false });
    expect(noUv.res.status).toBe(400);
    // Signed for another website.
    const phish = await passkeyLogin(device, browser(app), { origin: 'https://evil.example' });
    expect(phish.res.status).toBe(400);
    // A passkey nobody registered here.
    const stranger = softAuthenticator({ rpID, origin });
    const unknown = await passkeyLogin(stranger);
    expect(unknown.res.status).toBe(400);
    expect(unknown.res.body.error.code).toBe('PASSKEY_UNKNOWN');

    // A suspended account can't use its passkey either.
    await db('users').where({ id: u.id }).update({ status: 'suspended' });
    const suspended = await passkeyLogin(device);
    expect(suspended.res.status).toBe(403);
  });

  it('removing a passkey stops it working; others can’t remove it; staff still need their code', async () => {
    const u = await customer({ balance: 0 });
    const { device, passkey } = await withPasskey(u);
    const other = await customer({ balance: 0 });
    expect((await other.c.del(`${A}/account/passkeys/${passkey.id}`)).status).toBe(404);
    expect((await u.c.del(`${A}/account/passkeys/${passkey.id}`)).status).toBe(200);
    expect((await passkeyLogin(device)).res.body.error.code).toBe('PASSKEY_UNKNOWN');
    expect((await browser(app).get(`${A}/account/passkeys`)).status).toBe(401);

    const s = await staff(['support']);
    const { device: staffKey } = await withPasskey(s);
    const r = await passkeyLogin(staffKey);
    expect(r.res.status).toBe(200);
    expect(r.res.body.mfaRequired).toBe(true);
    expect(r.res.body.method).toBe('totp');
  });
});

it('a passkey covers the bare domain and www, and nothing else', () => {
  for (const url of ['https://www.example.com.ng', 'https://example.com.ng']) {
    const rp = relyingParty(url, ['https://admin.example.com.ng', 'https://evil.com']);
    expect(rp.rpID).toBe('example.com.ng');
    expect(rp.origins.sort()).toEqual(
      [
        'https://admin.example.com.ng',
        'https://example.com.ng',
        'https://www.example.com.ng',
      ].sort(),
    );
  }
});

describe('the domain in the address bar', () => {
  const other = 'https://test-domain.example.ng';
  const onOther = { headers: { Host: 'test-domain.example.ng', Origin: other } };

  it('works on whatever domain the site is opened on, not just APP_URL', async () => {
    const u = await customer();
    const opts = await u.c.post(`${A}/account/passkeys/options`, { password: u.password }, onOther);
    expect(opts.status).toBe(200);
    expect(opts.body.rp.id).toBe('test-domain.example.ng');
    const device = softAuthenticator({ rpID: 'test-domain.example.ng', origin: other });
    const add = await u.c.post(
      `${A}/account/passkeys`,
      { response: device.create(opts.body) },
      onOther,
    );
    expect(add.status).toBe(201);

    const c = browser(app);
    await c.get(`${A}/auth/csrf`, onOther);
    const login = await c.post(`${A}/auth/passkey/options`, {}, onOther);
    expect(login.body.rpId).toBe('test-domain.example.ng');
    const res = await c.post(
      `${A}/auth/passkey/login`,
      { response: device.get(login.body) },
      onOther,
    );
    expect(res.status).toBe(200);

    // The same passkey presented to the APP_URL domain is refused.
    const c2 = browser(app);
    await c2.get(`${A}/auth/csrf`);
    const opts2 = await c2.post(`${A}/auth/passkey/options`);
    const res2 = await c2.post(`${A}/auth/passkey/login`, { response: device.get(opts2.body) });
    expect(res2.status).toBe(400);
  });

  it('a page on another host does not get its own domain', async () => {
    const c = browser(app);
    await c.get(`${A}/auth/csrf`);
    const opts = await c.post(
      `${A}/auth/passkey/options`,
      {},
      {
        headers: { Origin: 'https://phish.example' },
      },
    );
    if (opts.status === 200) expect(opts.body.rpId).toBe(rpID);
    else expect(opts.status).toBe(403);
  });
});
