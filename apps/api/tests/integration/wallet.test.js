import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import { TOTP, Secret } from 'otpauth';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { createUser } from '../../src/auth/users.js';
import {
  postJournal,
  systemAccountId,
  checkLedgerIntegrity,
  ensureWallet,
} from '../../src/wallet/ledger.js';
import { reconcilePendingFundings } from '../../src/wallet/funding.js';
import { setSetting } from '../../src/services/settings.js';
import { env } from '../../src/config/env.js';
import { startMockPaystack } from '../mocks/paystack.js';
import { browser, newUser, lastMessage } from './helpers/client.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const A = '/api/v1';
let mock;

beforeAll(async () => {
  mock = await startMockPaystack({ port: 4198, secretKey: 'sk_test_mock' });
});
afterAll(async () => {
  await mock.close();
  await db.destroy();
});

async function verifiedCustomer() {
  const u = newUser();
  const id = await createUser(db, { ...u, phone: '+234' + u.phone.slice(1), verified: true });
  const c = browser(app);
  expect(
    (await c.post(`${A}/auth/login`, { identifier: u.email, password: u.password })).status,
  ).toBe(200);
  return { c, id, ...u };
}

async function staff(roles) {
  const u = newUser();
  await createUser(db, { ...u, phone: '+234' + u.phone.slice(1), verified: true, roles });
  const c = browser(app);
  await c.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
  const setup = await c.post(`${A}/account/2fa/totp/setup`);
  await c.post(`${A}/account/2fa/totp/enable`, {
    code: new TOTP({ secret: Secret.fromBase32(setup.body.secret) }).generate(),
  });
  return c;
}

function webhook(payload, { sign = true, secret = 'sk_test_mock' } = {}) {
  const body = JSON.stringify(payload);
  const req = request(app).post(`${A}/webhooks/paystack`).set('Content-Type', 'application/json');
  if (sign)
    req.set('x-paystack-signature', secret === 'sk_test_mock' ? mock.sign(body) : 'f'.repeat(128));
  return req.send(body);
}

const balanceOf = async (userId) =>
  Number((await db('wallets').where({ user_id: userId }).first()).balance);

describe('ledger', () => {
  it('rejects unbalanced journals and overdrafts, and is idempotent per source', async () => {
    const userId = await createUser(db, {
      ...newUser(),
      phone: '+2349' + String(Date.now()).slice(-9),
      password: 'Passw0rd!x',
    });
    const w = await ensureWallet(db, userId);
    await expect(
      db.transaction((trx) =>
        postJournal(trx, {
          type: 'bonus',
          description: 'x',
          sourceType: 'test',
          sourceId: 1,
          lines: [
            { accountId: w.account_id, amount: 100 },
            { accountId: w.account_id, amount: -99 },
          ],
        }),
      ),
    ).rejects.toThrow(/Unbalanced/);

    const promo = await db.transaction((trx) => systemAccountId(trx, 'promotions'));
    const post = (sourceId, amount) =>
      db.transaction((trx) =>
        postJournal(trx, {
          type: 'bonus',
          description: 'Test',
          sourceType: 'test',
          sourceId,
          lines: [
            { accountId: w.account_id, amount },
            { accountId: promo, amount: -amount },
          ],
        }),
      );
    const first = await post(1000 + userId, 5_000);
    const again = await post(1000 + userId, 5_000);
    expect(again).toMatchObject({ id: first.id, duplicate: true });
    expect(await balanceOf(userId)).toBe(5_000);

    await expect(post(2000 + userId, -6_000)).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect(await balanceOf(userId)).toBe(5_000); // rolled back

    await db('wallets').where({ user_id: userId }).update({ status: 'frozen' });
    await expect(post(3000 + userId, -1_000)).rejects.toMatchObject({ code: 'WALLET_FROZEN' });
    await db('wallets').where({ user_id: userId }).update({ status: 'active' });

    const entries = await db('ledger_entries').where({ account_id: w.account_id }).orderBy('id');
    expect(entries.map((e) => Number(e.balance_after))).toEqual([5_000]);
  });

  it('keeps balances exact under concurrent postings (row locks)', async () => {
    const userId = await createUser(db, {
      ...newUser(),
      phone: '+2347' + String(Date.now()).slice(-9),
      password: 'Passw0rd!x',
    });
    const w = await ensureWallet(db, userId);
    const promo = await db.transaction((trx) => systemAccountId(trx, 'promotions'));
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        db.transaction((trx) =>
          postJournal(trx, {
            type: 'bonus',
            description: 'c',
            sourceType: 'concurrency',
            sourceId: userId * 100 + i,
            lines: [
              { accountId: w.account_id, amount: 250 },
              { accountId: promo, amount: -250 },
            ],
          }),
        ),
      ),
    );
    expect(await balanceOf(userId)).toBe(5_000);
    const last = await db('ledger_entries')
      .where({ account_id: w.account_id })
      .orderBy('id', 'desc')
      .first();
    expect(Number(last.balance_after)).toBe(5_000);
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });

  it('refuses UPDATE/DELETE on ledger rows (append-only triggers)', async () => {
    const e = await db('ledger_entries').first('id');
    await expect(db('ledger_entries').where({ id: e.id }).update({ amount: 1 })).rejects.toThrow(
      /append-only/,
    );
    await expect(db('ledger_entries').where({ id: e.id }).del()).rejects.toThrow(/append-only/);
  });

  it('detects a tampered wallet balance', async () => {
    const userId = await createUser(db, {
      ...newUser(),
      phone: '+2348' + String(Date.now()).slice(-9),
      password: 'Passw0rd!x',
    });
    await ensureWallet(db, userId);
    await db('wallets').where({ user_id: userId }).update({ balance: 999 });
    const r = await checkLedgerIntegrity(db);
    expect(r.ok).toBe(false);
    expect(r.walletMismatches.map((m) => Number(m.userId))).toContain(userId);
    await db('wallets').where({ user_id: userId }).update({ balance: 0 });
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });
});

describe('wallet funding (Paystack checkout)', () => {
  it('quotes the fee, initializes checkout idempotently, and credits once via webhook', async () => {
    const { c, id, email } = await verifiedCustomer();
    const w = await c.get(`${A}/wallet`);
    expect(w.body).toMatchObject({
      balance: 0,
      status: 'active',
      currency: 'NGN',
      funding: { bearer: 'customer' },
    });

    const q = await c.get(`${A}/wallet/quote?amount=100000`);
    expect(q.body).toMatchObject({ amount: 100_000, fee: 1_523, gross: 101_523 });
    expect((await c.get(`${A}/wallet/quote?amount=50`)).body.error.code).toBe(
      'AMOUNT_OUT_OF_RANGE',
    );

    const key = 'idem-key-12345678';
    const r1 = await c.post(
      `${A}/wallet/fund`,
      { amount: 100_000 },
      { headers: { 'Idempotency-Key': key } },
    );
    expect(r1.status).toBe(201);
    expect(r1.body.funding).toMatchObject({ status: 'pending', gross: 101_523 });
    expect(r1.body.funding.authorizationUrl).toContain('/checkout/FND-');
    const r2 = await c.post(
      `${A}/wallet/fund`,
      { amount: 100_000 },
      { headers: { 'Idempotency-Key': key } },
    );
    expect(r2.body.funding.reference).toBe(r1.body.funding.reference);
    expect(
      (
        await c.post(
          `${A}/wallet/fund`,
          { amount: 200_000 },
          { headers: { 'Idempotency-Key': key } },
        )
      ).body.error.code,
    ).toBe('IDEMPOTENCY_CONFLICT');

    const ref = r1.body.funding.reference;
    const paid = await request(`${mock.url}`).post(`/_mock/pay/${ref}`).send({});
    const payload = { event: 'charge.success', data: paid.body };

    expect((await webhook(payload, { secret: 'wrong' })).status).toBe(401);
    expect(await balanceOf(id)).toBe(0);

    const ok = await webhook(payload);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('successful');
    expect(await balanceOf(id)).toBe(100_000);

    // Replays (same body) and retries (new delivery, same reference) never double-credit
    expect((await webhook(payload)).body.status).toBe('duplicate');
    expect((await webhook({ ...payload, retry: 1 })).body.status).toBe('already');
    expect(await balanceOf(id)).toBe(100_000);

    // Ledger: gateway −gross, wallet +amount, fee income +fee
    const f = await db('wallet_fundings').where({ reference: ref }).first();
    const journal = await db('ledger_transactions')
      .where({ source_type: 'wallet_funding', source_id: f.id })
      .first();
    const lines = await db('ledger_entries as e')
      .join('ledger_accounts as a', 'a.id', 'e.account_id')
      .where('e.ledger_transaction_id', journal.id)
      .select('a.code', 'e.amount');
    expect(
      Object.fromEntries(
        lines.map((l) => [l.code.startsWith('wallet:') ? 'wallet' : l.code, Number(l.amount)]),
      ),
    ).toEqual({
      'system:gateway:paystack': -101_523,
      wallet: 100_000,
      'system:fee_income': 1_523,
    });

    const hist = await c.get(`${A}/wallet/history`);
    expect(hist.body.items[0]).toMatchObject({
      type: 'funding',
      amount: 100_000,
      balanceAfter: 100_000,
      direction: 'credit',
    });
    expect(lastMessage(email, 'wallet_funded').subject).toContain('₦1,000.00');
    const events = await db('payment_gateway_events')
      .where({ reference: ref })
      .select('status', 'signature_valid');
    expect(events.map((e) => e.status).sort()).toEqual(['ignored', 'processed', 'processed']);
  });

  it('holds amount mismatches for review instead of crediting', async () => {
    const { c, id } = await verifiedCustomer();
    const r = await c.post(`${A}/wallet/fund`, { amount: 500_000 });
    const ref = r.body.funding.reference;
    const paid = await request(mock.url).post(`/_mock/pay/${ref}`).send({ amount: 100 });
    const res = await webhook({ event: 'charge.success', data: paid.body });
    expect(res.body.status).toBe('review');
    expect(await balanceOf(id)).toBe(0);
    expect((await c.get(`${A}/wallet/fundings/${ref}`)).body.funding.status).toBe('review');
  });

  it('settles through the callback verify when the webhook is missed, and via the reconcile job', async () => {
    const { c, id } = await verifiedCustomer();
    const r = await c.post(`${A}/wallet/fund`, { amount: 300_000 });
    const ref = r.body.funding.reference;
    expect((await c.post(`${A}/wallet/fundings/${ref}/verify`)).body.funding.status).toBe(
      'pending',
    );
    await request(mock.url).post(`/_mock/pay/${ref}`).send({});
    const v = await c.post(`${A}/wallet/fundings/${ref}/verify`);
    expect(v.body.funding.status).toBe('successful');
    expect(v.body.balance).toBe(300_000);

    const r2 = await c.post(`${A}/wallet/fund`, { amount: 200_000 });
    await request(mock.url).post(`/_mock/pay/${r2.body.funding.reference}`).send({});
    await db('wallet_fundings')
      .where({ reference: r2.body.funding.reference })
      .update({ created_at: new Date(Date.now() - 15 * 60_000) });
    const summary = await reconcilePendingFundings(db);
    expect(summary.successful).toBeGreaterThanOrEqual(1);
    expect(await balanceOf(id)).toBe(500_000);

    // Another user can't see or verify it (no IDOR)
    const other = await verifiedCustomer();
    expect((await other.c.get(`${A}/wallet/fundings/${ref}`)).status).toBe(404);
  });

  it('platform fee bearer charges no fee', async () => {
    await setSetting(db, 'wallet.feeBearer', 'platform');
    const { c } = await verifiedCustomer();
    expect((await c.get(`${A}/wallet/quote?amount=100000`)).body).toMatchObject({
      fee: 0,
      gross: 100_000,
    });
    await setSetting(db, 'wallet.feeBearer', 'customer');
  });

  it('requires sign-in, and verification when the site turns it on', async () => {
    expect((await request(app).get(`${A}/wallet`)).status).toBe(401);
    await setSetting(db, 'auth.requireEmailVerification', true);
    try {
      const c = browser(app);
      await c.post(`${A}/auth/signup`, newUser());
      expect((await c.get(`${A}/wallet`)).body.error.code).toBe('VERIFICATION_REQUIRED');
    } finally {
      await setSetting(db, 'auth.requireEmailVerification', false);
    }
    // Off (the default): a new account can use its wallet straight away.
    const d = browser(app);
    await d.post(`${A}/auth/signup`, newUser());
    expect((await d.get(`${A}/wallet`)).status).toBe(200);
  });
});

describe('dedicated virtual accounts', () => {
  it('creates one account per user and credits bank transfers minus the transfer fee', async () => {
    const { c, id } = await verifiedCustomer();
    const r = await c.post(`${A}/wallet/virtual-account`);
    expect(r.status).toBe(201);
    // Test keys: Paystack only issues accounts at its pretend test bank.
    expect(r.body.virtualAccount).toMatchObject({ bankName: 'Test Bank' });
    expect(r.body.virtualAccount.accountNumber).toMatch(/^\d{10}$/);
    const again = await c.post(`${A}/wallet/virtual-account`);
    expect(again.body.virtualAccount.accountNumber).toBe(r.body.virtualAccount.accountNumber);

    const va = await db('virtual_accounts').where({ user_id: id }).first();
    mock.setWebhookUrl(null);
    const tx = {
      id: 777001,
      reference: `T777001${id}`,
      amount: 1_000_000,
      currency: 'NGN',
      status: 'success',
      channel: 'dedicated_nuban',
      customer: { customer_code: va.customer_code },
      authorization: { channel: 'dedicated_nuban', sender_name: 'ADA OKAFOR' },
      paid_at: new Date().toISOString(),
    };
    const res = await webhook({ event: 'charge.success', data: tx });
    expect(res.body.status).toBe('successful');
    expect(await balanceOf(id)).toBe(1_000_000 - 10_000); // 1% fee
    const res2 = await webhook({ event: 'charge.success', data: tx, retry: true });
    expect(res2.body.status).toBe('already');
    expect(await balanceOf(id)).toBe(990_000);
  });
});

describe('statements', () => {
  it('exports CSV (formula-safe) and PDF for a date range', async () => {
    const { c } = await verifiedCustomer();
    const r = await c.post(`${A}/wallet/fund`, { amount: 250_000 });
    await request(mock.url).post(`/_mock/pay/${r.body.funding.reference}`).send({});
    await c.post(`${A}/wallet/fundings/${r.body.funding.reference}/verify`);
    const today = new Date(Date.now() + 36e5).toISOString().slice(0, 10);
    const csv = await c.get(`${A}/wallet/statement?from=${today}&to=${today}&format=csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain(
      `nine-energy-statement-${today}-to-${today}.csv`,
    );
    expect(csv.text).toContain('Wallet funding');
    expect(csv.text).toContain('2,500.00');
    expect(csv.text).toMatch(/Closing balance,+2,500\.00|Closing balance.*"2,500.00"/);

    const pdf = await request(app)
      .get(`${A}/wallet/statement?from=${today}&to=${today}&format=pdf`)
      .set(
        'Cookie',
        [...c.jar.entries()]
          .filter(([, v]) => '/api/v1/wallet'.startsWith(v.path))
          .map(([n, v]) => `${n}=${encodeURIComponent(v.value)}`)
          .join('; '),
      )
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (d) => chunks.push(d));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');

    expect(
      (await c.get(`${A}/wallet/statement?from=2020-01-01&to=2026-01-01`)).body.error.code,
    ).toBe('BAD_RANGE');
  });
});

describe('manual adjustments (maker-checker)', () => {
  it('needs a second staff member to approve, and is audit-logged', async () => {
    const { c: customer, id } = await verifiedCustomer();
    const user = await db('users').where({ id }).first('public_id');
    const finance1 = await staff(['finance']);
    const finance2 = await staff(['finance']);
    const support = await staff(['support']);

    expect(
      (
        await support.post(`${A}/admin/wallet-adjustments`, {
          userId: user.public_id,
          direction: 'credit',
          amount: 50_000,
          reason: 'Goodwill credit',
        })
      ).status,
    ).toBe(403);
    const req = await finance1.post(`${A}/admin/wallet-adjustments`, {
      userId: user.public_id,
      direction: 'credit',
      amount: 50_000,
      reason: 'Goodwill credit for outage',
    });
    expect(req.status).toBe(201);
    const adjId = req.body.adjustment.id;
    expect(await balanceOf(id)).toBe(0);

    expect(
      (await finance1.post(`${A}/admin/wallet-adjustments/${adjId}/approve`)).body.error.code,
    ).toBe('MAKER_CHECKER');
    const ok = await finance2.post(`${A}/admin/wallet-adjustments/${adjId}/approve`, {
      note: 'Checked',
    });
    expect(ok.body.adjustment.status).toBe('approved');
    expect(await balanceOf(id)).toBe(50_000);
    expect(
      (await finance2.post(`${A}/admin/wallet-adjustments/${adjId}/approve`)).body.error.code,
    ).toBe('ALREADY_DECIDED');

    // A debit larger than the balance can't be approved
    const big = await finance1.post(`${A}/admin/wallet-adjustments`, {
      userId: user.public_id,
      direction: 'debit',
      amount: 60_000,
      reason: 'Reverse duplicate credit',
    });
    expect(
      (await finance2.post(`${A}/admin/wallet-adjustments/${big.body.adjustment.id}/approve`)).body
        .error.code,
    ).toBe('INSUFFICIENT_FUNDS');
    expect(
      (
        await finance2.post(`${A}/admin/wallet-adjustments/${big.body.adjustment.id}/reject`, {
          note: 'Too large',
        })
      ).body.adjustment.status,
    ).toBe('rejected');

    const hist = await customer.get(`${A}/wallet/history`);
    expect(hist.body.items[0]).toMatchObject({ type: 'manual_credit', amount: 50_000 });
    const actions = (
      await db('audit_logs').where('action', 'like', 'wallet.adjustment_%').select('action')
    ).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'wallet.adjustment_request',
        'wallet.adjustment_approve',
        'wallet.adjustment_reject',
      ]),
    );
  });
});

describe('integrations and cron', () => {
  it('stores Paystack keys encrypted and only ever returns them masked', async () => {
    const admin = await staff(['super_admin']);
    const put = await admin.put(`${A}/admin/integrations/paystack`, {
      enabled: true,
      mode: 'test',
      secrets: { secretKey: 'sk_test_mock' },
      public: { publicKey: 'pk_test_abc123' },
    });
    expect(put.status).toBe(200);
    expect(put.body.secrets.secretKey).toBe('sk_test_****mock');
    const row = await db('integrations').where({ provider: 'paystack' }).first();
    expect(row.secret_config).not.toContain('sk_test_mock');
    const keep = await admin.put(`${A}/admin/integrations/paystack`, {
      enabled: true,
      mode: 'test',
      secrets: { secretKey: '' },
    });
    expect(keep.body.secrets.secretKey).toBe('sk_test_****mock'); // blank keeps the old key
    const financeOnly = await staff(['finance']);
    expect((await financeOnly.get(`${A}/admin/integrations/paystack`)).status).toBe(403);

    // The key decides the mode: a test key with "Live" picked is saved as test.
    const live = await admin.put(`${A}/admin/integrations/paystack`, {
      enabled: true,
      mode: 'live',
      secrets: { secretKey: '' },
      public: { publicKey: 'pk_test_abc123' },
    });
    expect(live.body.mode).toBe('test');
    // Public and secret keys from different modes are refused.
    const mixed = await admin.put(`${A}/admin/integrations/paystack`, {
      enabled: true,
      mode: 'test',
      secrets: { secretKey: '' },
      public: { publicKey: 'pk_live_abc123' },
    });
    expect(mixed.status).toBe(422);
    expect(mixed.body.error.details.fields.publicKey).toMatch(/pk_test_/);
  });

  it('runs jobs only with the cron secret', async () => {
    expect((await request(app).post('/internal/cron/ledger-integrity')).status).toBe(401);
    const r = await request(app)
      .post('/internal/cron/ledger-integrity')
      .set('X-Cron-Secret', env.CRON_SECRET);
    expect(r.status).toBe(200);
    expect(r.body.result.ok).toBe(true);
    expect(
      (await request(app).post('/internal/cron/nope').set('X-Cron-Secret', env.CRON_SECRET)).status,
    ).toBe(404);
  });
});
