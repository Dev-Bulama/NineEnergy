import { describe, it, expect, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { browser, mobile, lastCode, clearOutbox } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { staff, customer } = fixtures(db, app);
const tag = String(Date.now() % 1e7);
const mail = (n) => `old${n}.${tag}@example.com`;
// Always 11 digits on a real network prefix, whatever the clock says.
const phone = (n) => `0803${tag.padStart(7, '0').slice(-6)}${n}`;

afterAll(async () => {
  await db.destroy();
});

// The old app's export: these columns, "+234 " phones (some not valid mobiles), ₦ balances.
const csv = (rows) =>
  [
    '"Full Name","Email","Phone","Orders","Wallet Balance","Status"',
    ...rows.map((r) => r.map((c) => `"${c}"`).join(',')),
  ].join('\r\n');

describe('importing customers from the old app', () => {
  let admin;
  let run;
  let existing;

  it('only staff who can edit users import, and the file is checked first', async () => {
    admin = await staff(['super_admin']);
    const support = await staff(['support']);
    existing = await customer({ balance: 0 });
    const file = csv([
      ['Amina  Bello', mail(1), `+234 ${phone(1).slice(1)}`, '12', '₦1,250.50', 'active'],
      ['Chidi Okafor', mail(2), '+234 5833688888', '0', '₦0', 'inactive'],
      ['Tunde', mail(3), '', '3', '₦0', 'active'],
      ['Copy Of Amina', mail(1).toUpperCase(), '', '0', '₦0', 'active'],
      ['Already Here', existing.email, '', '5', '₦0', 'active'],
      ['No Email', 'not-an-email', '08030000000', '0', '₦0', 'active'],
      ['', mail(4), '', '0', '₦0', 'inactive'],
    ]);
    expect(
      (await support.c.post(`${A}/admin/users/imports`, { filename: 'u.csv', csv: file })).status,
    ).toBe(403);
    const bad = await admin.c.post(`${A}/admin/users/imports`, {
      csv: '"Name","Phone"\r\n"A","1"',
    });
    expect(bad.status).toBe(422);

    const res = await admin.c.post(`${A}/admin/users/imports`, {
      filename: 'users.csv',
      csv: file,
    });
    expect(res.status).toBe(201);
    run = res.body;
    expect(run.status).toBe('preview');
    expect(run.summary).toMatchObject({
      total: 7,
      new: 4,
      exists: 1,
      duplicate: 1,
      invalid: 1,
      noPhone: 3,
      inactive: 2,
      withOrders: 2,
      withBalance: 1,
      balanceTotal: 125050,
    });
    const amina = run.sample.find((r) => r.email === mail(1) && r.outcome === 'new');
    expect(amina).toMatchObject({
      firstName: 'Amina',
      lastName: 'Bello',
      phone: `+234${phone(1).slice(1)}`,
    });
    expect(run.sample.find((r) => r.email === mail(2)).warnings).toContain('phone_invalid');
    // Nothing is created by a preview.
    expect(
      await db('users')
        .where({ email: mail(1) })
        .first(),
    ).toBeUndefined();
  });

  it('creates the accounts when confirmed, once, with no password anyone knows', async () => {
    // Rows with no valid email can be downloaded to fix.
    const skipped = await admin.c.get(`${A}/admin/users/imports/${run.id}/skipped.csv`);
    expect(skipped.status).toBe(200);
    expect(skipped.text).toContain('not-an-email');
    expect(skipped.text).not.toContain(mail(1));

    const res = await admin.c.post(
      `${A}/admin/users/imports/${run.id}/confirm`,
      {},
      { headers: { 'x-wait': '1' } },
    );
    expect(res.status).toBe(202);
    const done = (await admin.c.get(`${A}/admin/users/imports/${run.id}`)).body;
    // Everyone new, active or inactive, and the row without a name too.
    expect(done).toMatchObject({ status: 'imported', created: 4, claimed: 0 });
    expect(
      (
        await db('users')
          .where({ email: mail(4) })
          .first()
      ).first_name,
    ).toBe('Customer');
    expect(
      (
        await db('users')
          .where({ email: mail(2) })
          .first()
      ).status,
    ).toBe('active');
    const amina = await db('users')
      .where({ email: mail(1) })
      .first();
    expect(amina).toMatchObject({ claim_required: 1, first_name: 'Amina' });
    expect(JSON.parse(amina.legacy)).toMatchObject({ orders: 12, balance: 125050 });
    // Wallet balances are never credited by the import.
    const w = await db('wallets').where({ user_id: amina.id }).first();
    expect(Number(w?.balance || 0)).toBe(0);
    expect(
      (
        await db('users')
          .where({ email: mail(2) })
          .first()
      ).phone,
    ).toBeNull();
    const again = await admin.c.post(`${A}/admin/users/imports/${run.id}/confirm`, {});
    expect(again.status).toBe(409);
    const audit = await db('audit_logs')
      .where({ action: 'users.import', entity_id: String(run.id) })
      .first();
    expect(audit).toBeTruthy();
    const list = (await admin.c.get(`${A}/admin/users?q=${encodeURIComponent(mail(1))}`)).body;
    expect(list.items[0].imported).toBe(true);
    const imported = (await admin.c.get(`${A}/admin/users?source=imported&pageSize=100`)).body;
    const emails = imported.items.map((u) => u.email);
    for (const n of [1, 2, 3, 4]) expect(emails).toContain(mail(n));
    expect(emails).not.toContain(existing.email);
  });

  it('signing in or up with an imported email leads to "Welcome back"', async () => {
    const c = browser(app);
    let res = await c.post(`${A}/auth/login`, { identifier: mail(1), password: 'anything1' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CLAIM_REQUIRED');
    expect(res.body.error.message).toMatch(/more secure platform/);
    // By phone too.
    res = await c.post(`${A}/auth/login`, { identifier: phone(1), password: 'anything1' });
    expect(res.body.error.code).toBe('CLAIM_REQUIRED');
    res = await c.post(`${A}/auth/signup`, {
      firstName: 'Amina',
      lastName: 'Bello',
      email: mail(1),
      phone: '08129999999',
      password: 'Passw0rd!x',
      acceptTerms: true,
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CLAIM_REQUIRED');
  });

  it('confirms with the emailed code, sets a password, signs in and can buy', async () => {
    clearOutbox();
    const c = browser(app);
    let res = await c.post(`${A}/auth/claim/start`, { identifier: mail(1) });
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ needsPhone: false });
    expect(res.body.email).not.toBe(mail(1)); // masked
    const code = lastCode(mail(1), 'claim_account');
    res = await c.post(`${A}/auth/claim/confirm`, {
      identifier: mail(1),
      code: code === '000000' ? '111111' : '000000',
      password: 'NewPassw0rd',
      acceptTerms: true,
    });
    expect(res.status).toBe(400);
    res = await c.post(`${A}/auth/claim/confirm`, {
      identifier: mail(1),
      code,
      password: 'NewPassw0rd',
      acceptTerms: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(mail(1));
    expect((await c.get(`${A}/auth/me`)).status).toBe(200);
    const u = await db('users')
      .where({ email: mail(1) })
      .first();
    expect(u.claim_required).toBe(0);
    expect(u.email_verified_at).toBeTruthy();
    // From now on a normal sign-in, and "Welcome back" is closed.
    res = await browser(app).post(`${A}/auth/login`, {
      identifier: mail(1),
      password: 'NewPassw0rd',
    });
    expect(res.status).toBe(200);
    res = await c.post(`${A}/auth/claim/start`, { identifier: mail(1) });
    expect(res.status).toBe(404);
  });

  it('asks for a phone number when the old one was not a valid mobile (in the app too)', async () => {
    const m = mobile(app);
    let res = await m.post(`${A}/auth/claim/start`, { identifier: mail(2) });
    expect(res.body.needsPhone).toBe(true);
    const code = lastCode(mail(2), 'claim_account');
    const body = { identifier: mail(2), code, password: 'NewPassw0rd', acceptTerms: true };
    res = await m.post(`${A}/auth/claim/confirm`, { ...body, phone: existing.phone });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PHONE_TAKEN');
    res = await m.post(`${A}/auth/claim/start`, { identifier: mail(2) });
    expect(res.status).toBe(429); // one code a minute
    await db('verification_codes')
      .whereIn(
        'user_id',
        db('users')
          .where({ email: mail(2) })
          .select('id'),
      )
      .update({ created_at: new Date(Date.now() - 120_000) });
    await m.post(`${A}/auth/claim/start`, { identifier: mail(2) });
    res = await m.post(`${A}/auth/claim/confirm`, {
      ...body,
      code: lastCode(mail(2), 'claim_account'),
      phone: phone(2),
    });
    expect(res.status).toBe(200);
    expect(res.body.tokens?.accessToken).toBeTruthy();
    expect(
      (
        await db('users')
          .where({ email: mail(2) })
          .first()
      ).phone,
    ).toBe(`+234${phone(2).slice(1)}`);
  });

  it('a password reset link also confirms an imported account', async () => {
    clearOutbox();
    const c = browser(app);
    await c.post(`${A}/auth/password/forgot`, { email: mail(3) });
    // Tunde has no phone, so the reset alone leaves "Welcome back" (which asks for one).
    const msg = (await import('./helpers/client.js')).lastMessage(mail(3), 'password_reset');
    const token = msg.text.match(/token=([^\s&]+)/)[1];
    const res = await c.post(`${A}/auth/password/reset`, {
      token: decodeURIComponent(token),
      password: 'NewPassw0rd',
    });
    expect(res.status).toBe(200);
    expect(
      (
        await db('users')
          .where({ email: mail(3) })
          .first()
      ).claim_required,
    ).toBe(1);
  });

  it('carries on after a restart stopped an import part-way, without duplicates', async () => {
    const res = await admin.c.post(`${A}/admin/users/imports`, {
      csv: csv([
        ['Ada One', mail(5), '', '0', '₦0', 'active'],
        ['Ada Two', mail(6), '', '0', '₦0', 'inactive'],
      ]),
    });
    const id = res.body.id;
    // As if the server died after the first account: "importing", untouched for 5 minutes.
    const { createUser } = await import('../../src/auth/users.js');
    await createUser(db, {
      firstName: 'Ada',
      lastName: 'One',
      email: mail(5),
      phone: null,
      password: 'x-Passw0rd-x',
      extra: { claim_required: true, import_run_id: id },
    });
    await db('user_import_runs')
      .where({ id })
      .update({ status: 'importing', updated_at: new Date(Date.now() - 5 * 60_000) });
    expect((await admin.c.get(`${A}/admin/users/imports/${id}`)).body.stalled).toBe(true);
    await admin.c.post(
      `${A}/admin/users/imports/${id}/confirm`,
      {},
      { headers: { 'x-wait': '1' } },
    );
    const run = (await admin.c.get(`${A}/admin/users/imports/${id}`)).body;
    expect(run).toMatchObject({ status: 'imported', created: 2, stalled: false });
    const [{ n }] = await db('users')
      .whereIn('email', [mail(5), mail(6)])
      .count({ n: '*' });
    expect(Number(n)).toBe(2);
  });

  it('a preview can be thrown away', async () => {
    const res = await admin.c.post(`${A}/admin/users/imports`, {
      csv: csv([['Zed Last', mail(9), '', '0', '₦0', 'active']]),
    });
    expect((await admin.c.del(`${A}/admin/users/imports/${res.body.id}`)).status).toBe(200);
    expect(
      (await admin.c.get(`${A}/admin/users/imports`)).body.items.map((r) => r.id),
    ).not.toContain(res.body.id);
  });
});
