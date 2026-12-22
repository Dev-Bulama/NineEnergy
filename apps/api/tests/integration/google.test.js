import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { setSetting, getSetting } from '../../src/services/settings.js';
import { browser } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';
import { startMockGoogle, signGoogleToken, TEST_GOOGLE_CLIENT_ID } from '../mocks/google.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff } = fixtures(db, app);
let google;
let before;

const uniq = () => crypto.randomBytes(4).toString('hex');
const phone = () => `080${String(crypto.randomInt(10_000_000, 99_999_999))}`;

beforeAll(async () => {
  google = await startMockGoogle();
  process.env.GOOGLE_CERTS_URL = google.url;
  before = await getSetting(db, 'auth.google');
  await setSetting(db, 'auth.google', { enabled: true, clientId: TEST_GOOGLE_CLIENT_ID });
});

afterAll(async () => {
  await setSetting(db, 'auth.google', before);
  delete process.env.GOOGLE_CERTS_URL;
  await google.close();
  await db.destroy();
});

describe('Continue with Google', () => {
  it('is advertised only when an admin turns it on with a client ID', async () => {
    const c = browser(app);
    expect((await c.get(`${A}/auth/config`)).body.google).toEqual({
      clientId: TEST_GOOGLE_CLIENT_ID,
    });
    await setSetting(db, 'auth.google', { enabled: false, clientId: TEST_GOOGLE_CLIENT_ID });
    expect((await c.get(`${A}/auth/config`)).body.google).toBeNull();
    const credential = await signGoogleToken({ sub: uniq(), email: `off-${uniq()}@gmail.test` });
    const res = await c.post(`${A}/auth/google`, { credential });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('GOOGLE_DISABLED');
    await setSetting(db, 'auth.google', { enabled: true, clientId: TEST_GOOGLE_CLIENT_ID });
  });

  it('signs up a new person: asks for a phone, then creates a verified-email account', async () => {
    const c = browser(app);
    const email = `new-${uniq()}@gmail.test`;
    const sub = uniq();
    const credential = await signGoogleToken({ sub, email, name: 'Amaka Obi' });
    const first = await c.post(`${A}/auth/google`, { credential });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({
      needsPhone: true,
      profile: { email, firstName: 'Amaka', lastName: 'Obi' },
    });
    expect(await db('users').where({ email }).first('id')).toBeUndefined();

    const noTerms = await c.post(`${A}/auth/google`, { credential, phone: phone() });
    expect(noTerms.status).toBe(422);

    const res = await c.post(`${A}/auth/google`, {
      credential,
      phone: phone(),
      acceptTerms: true,
    });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      email,
      firstName: 'Amaka',
      lastName: 'Obi',
      emailVerified: true,
    });
    expect(res.body.user.customerId).toMatch(/^NE\d{8}$/);
    const row = await db('users').where({ email }).first('google_sub');
    expect(row.google_sub).toBe(sub);
    expect((await c.get(`${A}/auth/me`)).status).toBe(200);

    // Next time: straight in.
    const again = browser(app);
    const back = await again.post(`${A}/auth/google`, {
      credential: await signGoogleToken({ sub, email }),
    });
    expect(back.status).toBe(200);
    expect(back.body.user.email).toBe(email);
  });

  it('links an existing email account on first use and verifies its email', async () => {
    const u = await customer({ balance: 0 });
    await db('users').where({ id: u.id }).update({ email_verified_at: null });
    const c = browser(app);
    const res = await c.post(`${A}/auth/google`, {
      credential: await signGoogleToken({ sub: uniq(), email: u.email.toUpperCase() }),
    });
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(u.publicId);
    expect(res.body.user.emailVerified).toBe(true);
    // A different Google account for the same email is refused.
    const other = await browser(app).post(`${A}/auth/google`, {
      credential: await signGoogleToken({ sub: uniq(), email: u.email }),
    });
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe('GOOGLE_MISMATCH');
  });

  it('still asks for the second step when the account uses two-step sign-in', async () => {
    const s = await staff(['support']);
    const res = await browser(app).post(`${A}/auth/google`, {
      credential: await signGoogleToken({ sub: uniq(), email: s.email }),
    });
    expect(res.status).toBe(200);
    expect(res.body.mfaRequired).toBe(true);
    expect(res.body.user).toBeUndefined();
  });

  it('refuses tokens for another site, expired, unverified email, forged, and suspended accounts', async () => {
    const c = browser(app);
    const email = `bad-${uniq()}@gmail.test`;
    for (const claims of [
      { aud: 'someone-else.apps.googleusercontent.com' },
      { iss: 'https://evil.test' },
      { exp: Math.floor(Date.now() / 1000) - 600 },
    ]) {
      const res = await c.post(`${A}/auth/google`, {
        credential: await signGoogleToken({ sub: uniq(), email, ...claims }),
      });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('GOOGLE_INVALID');
    }
    const unverified = await c.post(`${A}/auth/google`, {
      credential: await signGoogleToken({ sub: uniq(), email, email_verified: false }),
    });
    expect(unverified.body.error.code).toBe('GOOGLE_EMAIL_UNVERIFIED');
    const good = await signGoogleToken({ sub: uniq(), email });
    const [h, p] = good.split('.');
    const forged = `${h}.${p}.${Buffer.from('nope').toString('base64url')}`;
    expect((await c.post(`${A}/auth/google`, { credential: forged })).status).toBe(401);

    const u = await customer({ balance: 0 });
    await db('users').where({ id: u.id }).update({ status: 'suspended' });
    const res = await c.post(`${A}/auth/google`, {
      credential: await signGoogleToken({ sub: uniq(), email: u.email }),
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('a phone already in use is refused at sign-up', async () => {
    const u = await customer({ balance: 0 });
    const res = await browser(app).post(`${A}/auth/google`, {
      credential: await signGoogleToken({ sub: uniq(), email: `p-${uniq()}@gmail.test` }),
      phone: u.phone,
      acceptTerms: true,
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PHONE_TAKEN');
  });

  it('admins can only turn it on with a valid client ID', async () => {
    const admin = await staff(['super_admin']);
    const bad = await admin.c.put(`${A}/admin/settings/auth.google`, {
      value: { enabled: true, clientId: '' },
    });
    expect(bad.status).toBe(422);
    const ok = await admin.c.put(`${A}/admin/settings/auth.google`, {
      value: { enabled: true, clientId: TEST_GOOGLE_CLIENT_ID },
    });
    expect(ok.status).toBe(200);
  });
});
