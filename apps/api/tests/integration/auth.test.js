import { describe, it, expect, afterAll, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { TOTP, Secret } from 'otpauth';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { decrypt } from '../../src/lib/crypto.js';
import { setSetting } from '../../src/services/settings.js';
import { browser, mobile, lastCode, lastMessage, clearOutbox, newUser } from './helpers/client.js';
import { fixtures } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const A = '/api/v1';
const { staff } = fixtures(db, app);

// These tests cover sign-up verification, which sites turn on in Admin › Settings › Security
// (off by default); the switched-off case is tested at the end.
beforeAll(async () => {
  await setSetting(db, 'auth.requireEmailVerification', true);
  await setSetting(db, 'auth.requirePhoneVerification', true);
});
afterAll(async () => {
  await setSetting(db, 'auth.requireEmailVerification', false);
  await setSetting(db, 'auth.requirePhoneVerification', false);
  await db.destroy();
});
beforeEach(() => clearOutbox());

async function signupVerified(client, overrides) {
  const u = newUser(overrides);
  const res = await client.post(`${A}/auth/signup`, u);
  expect(res.status).toBe(201);
  const phone = res.body.user.phone;
  expect(
    (await client.post(`${A}/auth/verify/email`, { code: lastCode(u.email, 'verify_email') }))
      .status,
  ).toBe(200);
  const v = await client.post(`${A}/auth/verify/phone`, { code: lastCode(phone, 'verify_phone') });
  expect(v.body.user.needsVerification).toBe(false);
  return { ...u, phone };
}

const totpNow = (secret, offset = 0) =>
  new TOTP({ secret: Secret.fromBase32(secret) }).generate({
    timestamp: Date.now() + offset * 30_000,
  });

describe('caching and CSRF renewal', () => {
  it('marks API responses private and never stored, unless a route says otherwise', async () => {
    const api = request(app);
    for (const path of ['/auth/csrf', '/account', '/wallet', '/nope'])
      expect((await api.get(`${A}${path}`)).headers['cache-control']).toMatch(/no-store/);
    expect((await api.get(`${A}/bootstrap`)).headers['cache-control']).toBe('no-cache');
  });

  it('issues a fresh CSRF token on ?renew=1, so the web app can recover from a stale one', async () => {
    const c = browser(app);
    const first = (await c.get(`${A}/auth/csrf`)).body.csrfToken;
    expect((await c.get(`${A}/auth/csrf`)).body.csrfToken).toBe(first);
    const renewed = (await c.get(`${A}/auth/csrf?renew=1`)).body.csrfToken;
    expect(renewed).not.toBe(first);
    expect(renewed.length).toBeGreaterThanOrEqual(20);
  });
});

describe('signup & verification', () => {
  it('creates an account, signs in with cookies and requires verification', async () => {
    const c = browser(app);
    const u = newUser();
    const res = await c.post(`${A}/auth/signup`, u);
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      email: u.email,
      emailVerified: false,
      phoneVerified: false,
      needsVerification: true,
      roles: ['customer'],
      isStaff: false,
      hasPin: false,
    });
    expect(res.body.user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.user).not.toHaveProperty('password_hash');
    expect(res.body.tokens).toBeUndefined(); // web: cookies only

    const cookies = [res.headers['set-cookie']].flat().join('\n');
    expect(cookies).toMatch(
      /nine_at=[^;]+; Max-Age=900; Path=\/api; Expires=[^;]+; HttpOnly; SameSite=Lax/,
    );
    expect(cookies).toMatch(/nine_rt=[^;]+; Max-Age=2592000; Path=\/api\/v1\/auth;.*HttpOnly/);
    expect(cookies).toMatch(/nine_csrf=/);

    expect((await c.get(`${A}/auth/me`)).body.user.email).toBe(u.email);

    // Codes were "sent" (captured) to email + phone; the password hash is argon2id
    const row = await db('users').where({ email: u.email }).first();
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
    const emailMsg = lastMessage(u.email, 'verify_email');
    expect(emailMsg.html).toContain('Verify your email');

    // Wrong code counts, right code verifies
    expect(
      (
        await c.post(`${A}/auth/verify/email`, {
          code: '000000' === lastCode(u.email, 'verify_email') ? '111111' : '000000',
        })
      ).body.error.code,
    ).toBe('CODE_INVALID');
    expect(
      (await c.post(`${A}/auth/verify/email`, { code: lastCode(u.email, 'verify_email') })).body
        .user.emailVerified,
    ).toBe(true);
    const r2 = await c.post(`${A}/auth/verify/phone`, {
      code: lastCode(row.phone, 'verify_phone'),
    });
    expect(r2.body.user).toMatchObject({ phoneVerified: true, needsVerification: false });
  });

  it('normalises phone numbers and rejects duplicates', async () => {
    const c = browser(app);
    const u = newUser();
    await c.post(`${A}/auth/signup`, u);
    const dupEmail = await browser(app).post(`${A}/auth/signup`, {
      ...newUser(),
      email: u.email.toUpperCase(),
    });
    expect(dupEmail.status).toBe(409);
    expect(dupEmail.body.error.code).toBe('EMAIL_TAKEN');
    const intl = '+234 ' + u.phone.slice(1);
    const dupPhone = await browser(app).post(`${A}/auth/signup`, { ...newUser(), phone: intl });
    expect(dupPhone.body.error.code).toBe('PHONE_TAKEN');
  });

  it('validates input with field messages', async () => {
    const res = await browser(app).post(`${A}/auth/signup`, {
      ...newUser(),
      password: 'short',
      phone: '123',
      acceptTerms: false,
    });
    expect(res.status).toBe(422);
    expect(Object.keys(res.body.error.details.fields).sort()).toEqual([
      'acceptTerms',
      'password',
      'phone',
    ]);
  });

  it('links a valid referral code and rejects an unknown one', async () => {
    const ref = await db('users').where({ email: 'customer@nine.test' }).first();
    const bad = await browser(app).post(`${A}/auth/signup`, newUser({ referralCode: 'NOPE1234' }));
    expect(bad.body.error.code).toBe('INVALID_REFERRAL');
    const u = newUser({ referralCode: ref.referral_code.toLowerCase() });
    expect((await browser(app).post(`${A}/auth/signup`, u)).status).toBe(201);
    expect((await db('users').where({ email: u.email }).first()).referred_by).toBe(ref.id);
  });

  it('enforces a resend cooldown on codes', async () => {
    const c = browser(app);
    await c.post(`${A}/auth/signup`, newUser());
    const res = await c.post(`${A}/auth/verify/email/send`);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('CODE_COOLDOWN');
  });
});

describe('login', () => {
  it('signs in with email or any phone format, and signs out', async () => {
    const u = await signupVerified(browser(app));
    for (const identifier of [u.email.toUpperCase(), u.phone, '0' + u.phone.slice(4)]) {
      const c = browser(app);
      const res = await c.post(`${A}/auth/login`, { identifier, password: u.password });
      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe(u.email);
      expect((await c.get(`${A}/auth/me`)).status).toBe(200);
      expect((await c.post(`${A}/auth/logout`)).status).toBe(204);
      expect((await c.get(`${A}/auth/me`)).status).toBe(401);
    }
  });

  it('gives the same error for a wrong password and an unknown account', async () => {
    const u = await signupVerified(browser(app));
    const a = await browser(app).post(`${A}/auth/login`, {
      identifier: u.email,
      password: 'wrong-pass1',
    });
    const b = await browser(app).post(`${A}/auth/login`, {
      identifier: 'nobody@example.com',
      password: 'wrong-pass1',
    });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
    expect(a.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('locks the account after 5 failures, even with the right password', async () => {
    const u = await signupVerified(browser(app));
    for (let i = 0; i < 4; i++) {
      expect(
        (
          await browser(app).post(`${A}/auth/login`, {
            identifier: u.email,
            password: 'nope-nope1',
          })
        ).status,
      ).toBe(401);
    }
    const fifth = await browser(app).post(`${A}/auth/login`, {
      identifier: u.email,
      password: 'nope-nope1',
    });
    expect(fifth.status).toBe(423);
    expect(fifth.body.error.code).toBe('ACCOUNT_LOCKED');
    const right = await browser(app).post(`${A}/auth/login`, {
      identifier: u.email,
      password: u.password,
    });
    expect(right.status).toBe(423);
    const history = await db('login_history')
      .join('users', 'users.id', 'login_history.user_id')
      .where('users.email', u.email)
      .select('reason');
    expect(history.map((h) => h.reason)).toEqual(
      expect.arrayContaining(['bad_password', 'locked']),
    );
  });

  it('refuses suspended accounts', async () => {
    const u = await signupVerified(browser(app));
    await db('users').where({ email: u.email }).update({ status: 'suspended' });
    const res = await browser(app).post(`${A}/auth/login`, {
      identifier: u.email,
      password: u.password,
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('uses a browser-session refresh cookie when "remember me" is off', async () => {
    const u = await signupVerified(browser(app));
    const res = await browser(app).post(`${A}/auth/login`, {
      identifier: u.email,
      password: u.password,
      remember: false,
    });
    const rt = [res.headers['set-cookie']].flat().find((c) => c.startsWith('nine_rt='));
    expect(rt).not.toMatch(/Max-Age/);
  });

  it('emails a new-device alert on sign-in from an unknown device', async () => {
    const u = await signupVerified(browser(app));
    await browser(app).post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    clearOutbox();
    await browser(app).post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    expect(lastMessage(u.email, 'new_device')).toBeTruthy();
  });
});

describe('refresh token rotation', () => {
  it('rotates, and revokes the whole session when an old token is replayed', async () => {
    const c = browser(app);
    const u = await signupVerified(c);
    const login = await c.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    expect(login.status).toBe(200);
    const first = c.jar.get('nine_rt').value;

    const r1 = await c.post(`${A}/auth/refresh`);
    expect(r1.status).toBe(200);
    const second = c.jar.get('nine_rt').value;
    expect(second).not.toBe(first);

    // Replay within the grace window → "stale" (multi-tab race), session survives
    const withCsrf = (r) =>
      r
        .set('Cookie', `nine_rt=${first}; nine_csrf=t0k3n-t0k3n-t0k3n-t0k3n`)
        .set('X-CSRF-Token', 't0k3n-t0k3n-t0k3n-t0k3n');
    const stale = await withCsrf(request(app).post(`${A}/auth/refresh`));
    expect(stale.body.error.code).toBe('REFRESH_STALE');
    expect((await c.get(`${A}/auth/me`)).status).toBe(200);

    // Age the rotation past the grace window, then replay → theft: whole family revoked
    await db('refresh_tokens')
      .where({ revoked_reason: 'rotated' })
      .update({ revoked_at: new Date(Date.now() - 60_000) });
    const replay = await withCsrf(request(app).post(`${A}/auth/refresh`));
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('SESSION_EXPIRED');
    expect((await c.post(`${A}/auth/refresh`)).status).toBe(401); // the legit new token is dead too
    expect((await c.get(`${A}/auth/me`)).status).toBe(401);
    const logged = await db('audit_logs').where({ action: 'auth.refresh_reuse_detected' }).first();
    expect(logged).toBeTruthy();
  });

  it('rejects expired refresh tokens', async () => {
    const c = browser(app);
    await signupVerified(c);
    await db('refresh_tokens')
      .update({ expires_at: new Date(Date.now() - 1000) })
      .whereNull('revoked_at')
      .where('created_at', '>', new Date(Date.now() - 60_000));
    expect((await c.post(`${A}/auth/refresh`)).status).toBe(401);
  });
});

describe('mobile (bearer) clients', () => {
  it('receives tokens in the body, uses Bearer auth and rotates via body', async () => {
    const m = mobile(app, { platform: 'ios' });
    const u = newUser();
    const res = await m.post(`${A}/auth/signup`, u);
    expect(res.status).toBe(201);
    expect(res.body.tokens.accessToken).toBeTruthy();
    expect(res.headers['set-cookie'] ?? []).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/^nine_at=/)]),
    );
    expect((await m.get(`${A}/auth/me`)).status).toBe(200);
    const old = m.state.refreshToken;
    const r = await m.post(`${A}/auth/refresh`, { refreshToken: old });
    expect(r.status).toBe(200);
    expect(m.state.refreshToken).not.toBe(old);
    const sess = await db('refresh_tokens').where({ platform: 'ios' }).first();
    expect(sess.device_id).toBe('test-device-0001');
  });
});

describe('CSRF', () => {
  it('blocks cookie-authenticated writes without the CSRF header', async () => {
    const c = browser(app);
    await signupVerified(c);
    const res = await c.post(`${A}/account/sessions/revoke-others`, {}, { csrf: false });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
    expect((await c.post(`${A}/account/sessions/revoke-others`)).status).toBe(200);
  });

  it('rejects form-encoded writes (cross-site form posts)', async () => {
    const res = await request(app)
      .post(`${A}/auth/login`)
      .type('form')
      .send('identifier=a@b.co&password=x');
    expect(res.status).toBe(415);
  });
});

describe('tokens', () => {
  it('rejects tampered, foreign-signed and alg=none access tokens', async () => {
    const m = mobile(app);
    await m.post(`${A}/auth/signup`, newUser());
    const [h, p, s] = m.state.accessToken.split('.');
    const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
    const forged = Buffer.from(JSON.stringify({ ...claims, sub: '1' })).toString('base64url');
    const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    for (const token of [`${h}.${forged}.${s}`, `${none}.${forged}.`, 'garbage']) {
      const res = await request(app).get(`${A}/auth/me`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(401);
    }
  });
});

describe('password reset', () => {
  it('always answers 202, emails a single-use link and signs out everywhere', async () => {
    const c = browser(app);
    const u = await signupVerified(c);
    const unknown = await browser(app).post(`${A}/auth/password/forgot`, {
      email: 'ghost@example.com',
    });
    expect(unknown.status).toBe(202);
    const res = await browser(app).post(`${A}/auth/password/forgot`, { email: u.email });
    expect(res.status).toBe(202);
    expect(res.body.message).toBe(unknown.body.message);
    const mail = lastMessage(u.email, 'password_reset');
    const token = decodeURIComponent(mail.text.match(/token=([^\s]+)/)[1]);

    const weak = await browser(app).post(`${A}/auth/password/reset`, { token, password: 'weak' });
    expect(weak.status).toBe(422);
    const ok = await browser(app).post(`${A}/auth/password/reset`, {
      token,
      password: 'N3wPassword!',
    });
    expect(ok.status).toBe(200);
    expect(
      (await browser(app).post(`${A}/auth/password/reset`, { token, password: 'An0therOne!' })).body
        .error.code,
    ).toBe('RESET_INVALID');
    expect((await c.get(`${A}/auth/me`)).status).toBe(401); // old session gone
    expect(
      (
        await browser(app).post(`${A}/auth/login`, {
          identifier: u.email,
          password: 'N3wPassword!',
        })
      ).status,
    ).toBe(200);
    expect(lastMessage(u.email, 'password_changed')).toBeTruthy();
  });
});

describe('account security', () => {
  it('changes password and signs out other sessions only', async () => {
    const c = browser(app);
    const u = await signupVerified(c);
    const other = browser(app);
    await other.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    const bad = await c.post(`${A}/account/password`, {
      currentPassword: 'nope',
      newPassword: 'Br4ndNewPass',
    });
    expect(bad.body.error.code).toBe('PASSWORD_INVALID');
    const ok = await c.post(`${A}/account/password`, {
      currentPassword: u.password,
      newPassword: 'Br4ndNewPass',
    });
    expect(ok.status).toBe(200);
    expect((await c.get(`${A}/auth/me`)).status).toBe(200);
    expect((await other.get(`${A}/auth/me`)).status).toBe(401);
  });

  it('lists sessions and revokes one; cannot revoke another user’s session (IDOR)', async () => {
    const c = browser(app);
    const u = await signupVerified(c);
    const phone = mobile(app, { deviceId: 'phone-abcdef12' });
    await phone.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    const list = (await c.get(`${A}/account/sessions`)).body.sessions;
    expect(list).toHaveLength(2);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    const mine = list.find((s) => !s.current);
    expect(mine.device).toBe('Android app');

    const intruder = browser(app);
    await signupVerified(intruder);
    expect((await intruder.del(`${A}/account/sessions/${mine.id}`)).status).toBe(404);
    expect((await phone.get(`${A}/auth/me`)).status).toBe(200);

    expect((await c.del(`${A}/account/sessions/${mine.id}`)).status).toBe(204);
    expect((await phone.get(`${A}/auth/me`)).status).toBe(401);
  });

  it('shows login history', async () => {
    const c = browser(app);
    const u = await signupVerified(c);
    await browser(app).post(`${A}/auth/login`, { identifier: u.email, password: 'bad-pass-1' });
    const items = (await c.get(`${A}/account/login-history`)).body.items;
    expect(items[0]).toMatchObject({ success: false, reason: 'bad_password' });
  });
});

describe('two-factor (TOTP)', () => {
  it('enrols, requires a code at sign-in, blocks replays, and supports recovery codes and trusted devices', async () => {
    const c = browser(app);
    const u = await signupVerified(c);
    const setup = await c.post(`${A}/account/2fa/totp/setup`);
    expect(setup.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(setup.body.otpauthUrl).toContain('issuer=The%20Nine%20Energy');
    const stored = await db('users').where({ email: u.email }).first();
    expect(stored.totp_secret_enc).not.toContain(setup.body.secret); // encrypted at rest
    expect(decrypt(stored.totp_secret_enc)).toBe(setup.body.secret);

    expect((await c.post(`${A}/account/2fa/totp/enable`, { code: '123456' })).status).toBe(400);
    const en = await c.post(`${A}/account/2fa/totp/enable`, {
      code: totpNow(setup.body.secret, -1),
    });
    expect(en.status).toBe(200);
    expect(en.body.recoveryCodes).toHaveLength(10);

    // Password alone is no longer enough
    const d = browser(app);
    const step1 = await d.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    expect(step1.body).toMatchObject({ mfaRequired: true, method: 'totp' });
    expect(d.jar.has('nine_at')).toBe(false);
    const wrong = await d.post(`${A}/auth/2fa/verify`, {
      mfaToken: step1.body.mfaToken,
      code: '000000',
    });
    expect(wrong.status).toBe(400);
    const code = totpNow(setup.body.secret);
    const ok = await d.post(`${A}/auth/2fa/verify`, {
      mfaToken: step1.body.mfaToken,
      code,
      rememberDevice: true,
    });
    expect(ok.status).toBe(200);
    expect(d.jar.has('nine_td')).toBe(true);

    // Same code can't be replayed for another sign-in
    const e = browser(app);
    const s2 = await e.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    expect(
      (await e.post(`${A}/auth/2fa/verify`, { mfaToken: s2.body.mfaToken, code })).status,
    ).toBe(400);
    // …but a recovery code works once
    const rc = en.body.recoveryCodes[0];
    expect(
      (await e.post(`${A}/auth/2fa/verify`, { mfaToken: s2.body.mfaToken, code: rc })).status,
    ).toBe(200);
    const f = browser(app);
    const s3 = await f.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    expect(
      (await f.post(`${A}/auth/2fa/verify`, { mfaToken: s3.body.mfaToken, code: rc })).status,
    ).toBe(400);

    // Trusted device skips the second step
    await d.post(`${A}/auth/logout`);
    const again = await d.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    expect(again.body.mfaRequired).toBeUndefined();
    expect(again.body.user.twoFactorMethod).toBe('totp');
  });

  it('SMS 2FA sends a code at sign-in', async () => {
    const c = browser(app);
    const u = await signupVerified(c);
    clearOutbox();
    expect((await c.post(`${A}/account/2fa/sms/send`)).status).toBe(202);
    expect(
      (await c.post(`${A}/account/2fa/sms/enable`, { code: lastCode(u.phone, 'mfa_setup') }))
        .status,
    ).toBe(200);
    clearOutbox();
    const d = browser(app);
    const s1 = await d.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    expect(s1.body).toMatchObject({ mfaRequired: true, method: 'sms' });
    expect(s1.body.destination).toMatch(/\*\*\*/);
    const ok = await d.post(`${A}/auth/2fa/verify`, {
      mfaToken: s1.body.mfaToken,
      code: lastCode(u.phone, 'login_2fa'),
    });
    expect(ok.status).toBe(200);
  });
});

describe('transaction PIN', () => {
  it('requires verification, sets, changes, locks after 5 wrong tries, and resets via SMS', async () => {
    const unverified = browser(app);
    await unverified.post(`${A}/auth/signup`, newUser());
    expect(
      (await unverified.post(`${A}/account/pin`, { pin: '2580', password: 'Passw0rd!x' })).body
        .error.code,
    ).toBe('VERIFICATION_REQUIRED');

    const c = browser(app);
    const u = await signupVerified(c);
    expect((await c.post(`${A}/account/pin`, { pin: '1234', password: u.password })).status).toBe(
      422,
    );
    expect((await c.post(`${A}/account/pin`, { pin: '2580', password: u.password })).status).toBe(
      201,
    );
    expect(
      (await c.post(`${A}/account/pin`, { pin: '3690', password: u.password })).body.error.code,
    ).toBe('PIN_ALREADY_SET');
    const pinRow = await db('transaction_pins')
      .join('users', 'users.id', 'transaction_pins.user_id')
      .where('users.email', u.email)
      .first();
    expect(pinRow.pin_hash).toMatch(/^\$argon2id\$/);

    expect((await c.put(`${A}/account/pin`, { currentPin: '2580', pin: '3690' })).status).toBe(200);
    for (let i = 1; i <= 4; i++) {
      const r = await c.put(`${A}/account/pin`, { currentPin: '0000', pin: '4826' });
      expect(r.body.error).toMatchObject({ code: 'PIN_INVALID', details: { attemptsLeft: 5 - i } });
    }
    expect(
      (await c.put(`${A}/account/pin`, { currentPin: '0000', pin: '4826' })).body.error.code,
    ).toBe('PIN_LOCKED');
    expect(
      (await c.put(`${A}/account/pin`, { currentPin: '3690', pin: '4826' })).body.error.code,
    ).toBe('PIN_LOCKED');

    expect((await c.post(`${A}/account/pin/reset/send`)).status).toBe(202);
    expect(
      (
        await c.post(`${A}/account/pin/reset`, {
          code: lastCode(u.phone, 'pin_reset'),
          pin: '7531',
        })
      ).status,
    ).toBe(200);
    expect((await c.put(`${A}/account/pin`, { currentPin: '7531', pin: '8642' })).status).toBe(200);
  });
});

describe('RBAC & admin', () => {
  it('keeps customers out of /admin', async () => {
    const c = browser(app);
    await signupVerified(c);
    const res = await c.get(`${A}/admin/me`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect((await request(app).get(`${A}/admin/me`)).status).toBe(401);
  });

  it('requires staff to enrol 2FA, then enforces per-permission access', async () => {
    const admin = browser(app);
    const login = await admin.post(`${A}/auth/login`, {
      identifier: 'support@nine.test',
      password: 'Demo12345',
    });
    expect(login.body.user).toMatchObject({ isStaff: true, roles: ['support'] });
    expect((await admin.get(`${A}/admin/me`)).body.error.code).toBe('MFA_ENROLLMENT_REQUIRED');

    const setup = await admin.post(`${A}/account/2fa/totp/setup`);
    await admin.post(`${A}/account/2fa/totp/enable`, { code: totpNow(setup.body.secret) });
    const me = await admin.get(`${A}/admin/me`);
    expect(me.status).toBe(200);
    expect(me.body.user.permissions).toContain('support.manage');
    expect(me.body.user.permissions).not.toContain('audit.read');
    expect((await admin.get(`${A}/admin/audit-logs`)).status).toBe(403);

    // staff can't switch 2FA off while the policy is on
    const off = await admin.post(`${A}/account/2fa/disable`, {
      password: 'Demo12345',
      code: totpNow(setup.body.secret, 1),
    });
    expect(off.body.error.code).toBe('MFA_REQUIRED_FOR_STAFF');

    const audit = await db('audit_logs').where({ action: 'auth.staff_login' }).first();
    expect(audit).toBeTruthy();
  });
});

describe('dev outbox', () => {
  it('is available outside production', async () => {
    expect((await request(app).get(`${A}/dev/outbox`)).status).toBe(200);
  });
});

describe('sign-up verification settings', () => {
  const signup = async () => {
    const c = browser(app);
    const u = newUser();
    const res = await c.post(`${A}/auth/signup`, u);
    return { c, u, res };
  };

  it('off: no codes are sent and the account works straight away', async () => {
    await setSetting(db, 'auth.requireEmailVerification', false);
    await setSetting(db, 'auth.requirePhoneVerification', false);
    clearOutbox();
    const { c, u, res } = await signup();
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      needsVerification: false,
      verificationRequired: { email: false, phone: false },
    });
    expect(lastMessage(u.email, 'verify_email')).toBeFalsy();
    expect((await c.get(`${A}/wallet`)).status).toBe(200);
    expect((await request(app).get(`${A}/auth/config`)).body).toMatchObject({
      requireEmailVerification: false,
      requirePhoneVerification: false,
    });
  });

  it('phone only: just the SMS code, and the message names the phone', async () => {
    await setSetting(db, 'auth.requirePhoneVerification', true);
    clearOutbox();
    const { c, u, res } = await signup();
    expect(res.body.user).toMatchObject({
      needsVerification: true,
      verificationRequired: { email: false, phone: true },
    });
    expect(lastMessage(u.email, 'verify_email')).toBeFalsy();
    const blocked = await c.get(`${A}/wallet`);
    expect(blocked.body.error).toMatchObject({
      code: 'VERIFICATION_REQUIRED',
      message: 'Verify your phone number first.',
    });
    // Turning it off frees accounts that were waiting.
    await setSetting(db, 'auth.requirePhoneVerification', false);
    expect((await c.get(`${A}/wallet`)).status).toBe(200);
  });

  it('email only: the email code is enough', async () => {
    await setSetting(db, 'auth.requireEmailVerification', true);
    clearOutbox();
    const { c, u } = await signup();
    const v = await c.post(`${A}/auth/verify/email`, { code: lastCode(u.email, 'verify_email') });
    expect(v.body.user).toMatchObject({ emailVerified: true, needsVerification: false });
    expect((await c.get(`${A}/wallet`)).status).toBe(200);
    await setSetting(db, 'auth.requireEmailVerification', true);
    await setSetting(db, 'auth.requirePhoneVerification', true);
  });

  it('admins switch each one in Settings › Security, audited', async () => {
    const admin = await staff(['super_admin']);
    const list = (await admin.c.get(`${A}/admin/settings`)).body;
    const keys = JSON.stringify(list);
    expect(keys).toContain('auth.requireEmailVerification');
    expect(keys).toContain('auth.requirePhoneVerification');
    const put = await admin.c.put(`${A}/admin/settings/auth.requireEmailVerification`, {
      value: false,
    });
    expect(put.status).toBe(200);
    expect((await request(app).get(`${A}/auth/config`)).body.requireEmailVerification).toBe(false);
    await setSetting(db, 'auth.requireEmailVerification', true);
  });
});
