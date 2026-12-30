import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { TOTP, Secret } from 'otpauth';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { createUser } from '../../src/auth/users.js';
import { setPin } from '../../src/auth/pin.js';
import {
  postJournal,
  systemAccountId,
  ensureWallet,
  checkLedgerIntegrity,
} from '../../src/wallet/ledger.js';
import {
  previewCatalogue,
  confirmCatalogueImport,
  syncCatalogue,
} from '../../src/catalogue/importer.js';
import { requeryDue, requeryTransaction } from '../../src/orders/purchase.js';
import { env } from '../../src/config/env.js';
import { startMockVtpass, SANDBOX, MOCK_KEYS } from '../mocks/vtpass.js';
import { browser, newUser, lastMessage } from './helpers/client.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const A = '/api/v1';
let mock;

async function fund(userId, amount) {
  await ensureWallet(db, userId);
  await db.transaction(async (trx) => {
    const w = await trx('wallets').where({ user_id: userId }).first('account_id');
    await postJournal(trx, {
      type: 'bonus',
      description: 'Test funds',
      sourceType: 'test_fund',
      sourceId: Date.now() * 1000 + Math.floor(Math.random() * 1000),
      lines: [
        { accountId: w.account_id, amount },
        { accountId: await systemAccountId(trx, 'promotions'), amount: -amount },
      ],
    });
  });
}

async function customer({ balance = 5_000_000, tier } = {}) {
  const u = newUser();
  const id = await createUser(db, { ...u, phone: '+234' + u.phone.slice(1), verified: true });
  if (tier) await db('users').where({ id }).update({ tier });
  await setPin(db, id, '2580');
  if (balance) await fund(id, balance);
  const c = browser(app);
  await c.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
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

// BIGINT columns come back as strings.
const nums = (row) =>
  Object.fromEntries(
    Object.entries(row).map(([k, v]) => [
      k,
      typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : v,
    ]),
  );
const balanceOf = async (id) =>
  Number((await db('wallets').where({ user_id: id }).first()).balance);
const txn = (reference) => db('transactions').where({ reference }).first();
const buy = (c, body, headers) =>
  c.post(`${A}/purchases`, { pin: '2580', ...body }, headers ? { headers } : undefined);

beforeAll(async () => {
  mock = await startMockVtpass({ port: 4197 });
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
});
afterAll(async () => {
  await mock.close();
  await db.destroy();
});

describe('catalogue import', () => {
  it('imports categories, services, variations and form fields; skips services it cannot render', async () => {
    const res = await request(app).get(`${A}/catalogue`);
    expect(res.status).toBe(200);
    const cats = Object.fromEntries(res.body.categories.map((c) => [c.slug, c]));
    expect(Object.keys(cats)).toEqual([
      'airtime',
      'data',
      'electricity-bill',
      'tv-subscription',
      'education',
    ]);
    expect(cats.airtime.services.map((s) => s.shortName)).toEqual([
      'MTN',
      'Airtel',
      'Glo',
      '9mobile',
    ]);
    const ikeja = cats['electricity-bill'].services.find((s) => s.code === 'ikeja-electric');
    expect(ikeja).toMatchObject({
      verify: 'meter',
      minAmount: 50_000,
      shortName: 'Ikeja Electric (IKEDC)',
    });
    expect(ikeja.fields.map((f) => f.key)).toEqual(['variation', 'beneficiary', 'amount', 'phone']);
    // VTpass lists no meter types for AEDC: defaults are added
    expect(
      cats['electricity-bill'].services
        .find((s) => s.code === 'abuja-electric')
        .variations.map((v) => v.code),
    ).toEqual(['prepaid', 'postpaid']);
    expect(cats.data.services[0].variations[2]).toMatchObject({
      code: 'mtn-1gb-1000',
      price: 100_000,
      fixedPrice: true,
    });
    const insurance = await db('services').where({ code: 'ui-insure' }).first();
    expect(insurance.is_active).toBe(0); // needs extra fields configured first
  });

  it('previews a diff, records price changes, and hides services VTpass drops', async () => {
    const admin = await staff(['admin']);
    let p = await admin.post(`${A}/admin/vtpass/catalogue/preview`);
    expect(p.status).toBe(200);
    expect(p.body.diff.summary).toMatchObject({
      newServices: 0,
      priceChanges: 0,
      missingServices: 0,
    });

    await request(mock.url)
      .post('/_mock/variation-price')
      .send({ serviceID: 'dstv', code: 'dstv-compact', amount: 8200 });
    await request(mock.url)
      .post('/_mock/add-service')
      .send({
        category: 'airtime',
        service: {
          serviceID: 'smile-airtime',
          name: 'Smile Airtime',
          minimium_amount: '50',
          maximum_amount: '5000',
          product_type: 'flexible',
        },
      });
    p = await admin.post(`${A}/admin/vtpass/catalogue/preview`);
    expect(p.body.diff.priceChanges).toEqual([
      expect.objectContaining({
        service: 'dstv',
        code: 'dstv-compact',
        from: 790_000,
        to: 820_000,
      }),
    ]);
    expect(p.body.diff.newServices).toEqual([
      expect.objectContaining({ code: 'smile-airtime', configurable: true }),
    ]);

    const ok = await admin.post(`${A}/admin/vtpass/catalogue/${p.body.runId}/confirm`, {
      activateNew: false,
    });
    expect(ok.body.counts).toMatchObject({ newServices: 1, priceChanges: 1 });
    expect(
      (await admin.post(`${A}/admin/vtpass/catalogue/${p.body.runId}/confirm`, {})).body.error.code,
    ).toBe('ALREADY_APPLIED');
    expect((await db('services').where({ code: 'smile-airtime' }).first()).is_active).toBe(0); // new = hidden until reviewed
    const change = await db('price_changes as p')
      .join('service_variations as v', 'v.id', 'p.variation_id')
      .where('v.code', 'dstv-compact')
      .first('p.*');
    expect(nums(change)).toMatchObject({ old_cost: 790_000, new_cost: 820_000, source: 'import' });

    await request(mock.url).post('/_mock/remove-service').send({ serviceID: 'smile-airtime' });
    const counts = await syncCatalogue(db);
    expect(counts.hidden).toBe(1);
    expect((await db('services').where({ code: 'smile-airtime' }).first()).upstream_missing).toBe(
      1,
    );

    const support = await staff(['support']);
    expect((await support.post(`${A}/admin/vtpass/catalogue/preview`)).status).toBe(403);
  });
});

describe('purchases', () => {
  it('buys airtime: debits once, settles to provider cost + margin, emails a receipt', async () => {
    const { c, id, email } = await customer();
    const key = 'buy-key-000000001';
    const r = await buy(
      c,
      { service: 'mtn', beneficiary: '0801 111 1111', amount: 50_000 },
      { 'Idempotency-Key': key },
    );
    expect(r.status).toBe(201);
    expect(r.body.transaction).toMatchObject({
      status: 'successful',
      beneficiary: '08011111111',
      amount: 50_000,
      total: 50_000,
    });
    expect(r.body.balance).toBe(4_950_000);
    const again = await buy(
      c,
      { service: 'mtn', beneficiary: '08011111111', amount: 50_000 },
      { 'Idempotency-Key': key },
    );
    expect(again.body.transaction.reference).toBe(r.body.transaction.reference);
    expect(await balanceOf(id)).toBe(4_950_000);

    const t = await txn(r.body.transaction.reference);
    expect(nums(t)).toMatchObject({ cost: 48_500, commission: 1_500, profit: 1_500 });
    expect(t.request_id).toMatch(/^\d{12}/);
    const sent = mock.state.calls.find(
      (x) => x.path === '/api/pay' && x.body.request_id === t.request_id,
    );
    expect(sent.body).toMatchObject({
      serviceID: 'mtn',
      billersCode: '08011111111',
      amount: 500,
      phone: '08011111111',
    });
    const journals = await db('ledger_transactions')
      .where({ source_type: 'transaction', source_id: t.id })
      .pluck('type');
    expect(journals.sort()).toEqual(['purchase', 'settlement']);
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
    expect(lastMessage(email, 'purchase_success').subject).toContain('purchase successful');
  });

  it('checks the PIN and the balance before any money moves', async () => {
    const { c, id } = await customer({ balance: 10_000 });
    const bad = await buy(c, {
      service: 'mtn',
      beneficiary: '08011111111',
      amount: 5_000,
      pin: '1111',
    });
    expect(bad.body.error.code).toBe('PIN_INVALID');
    const poor = await buy(c, { service: 'mtn', beneficiary: '08011111111', amount: 50_000 });
    expect(poor.status).toBe(409);
    expect(poor.body.error.code).toBe('INSUFFICIENT_FUNDS');
    expect(await db('transactions').where({ user_id: id })).toHaveLength(0);
    expect(await balanceOf(id)).toBe(10_000);
    expect(
      (await buy(c, { service: 'mtn', beneficiary: '12345', amount: 5_000 })).body.error.details
        .fields.beneficiary,
    ).toMatch(/phone/);
    expect(
      (await buy(c, { service: 'mtn', beneficiary: '08011111111', amount: 1_000 })).body.error
        .details.fields.amount,
    ).toBe('The minimum is ₦50.00');
    expect(
      (await buy(c, { service: 'ui-insure', beneficiary: '08011111111', amount: 1_000 })).body.error
        .code,
    ).toBe('SERVICE_UNAVAILABLE');
  });

  it('buys prepaid electricity: verifies the meter, shows the token, encrypts it at rest, texts it', async () => {
    const { c, phone } = await customer();
    const v = await c.post(`${A}/purchases/verify`, {
      service: 'ikeja-electric',
      beneficiary: '1111111111111',
      variation: 'prepaid',
    });
    expect(v.body.verification).toMatchObject({
      ok: true,
      customerName: 'TEST METER CUSTOMER',
      address: '12 Allen Avenue, Ikeja',
      minimumAmount: 50_000,
    });
    const wrong = await c.post(`${A}/purchases/verify`, {
      service: 'ikeja-electric',
      beneficiary: '9999999999999',
      variation: 'prepaid',
    });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.code).toBe('VERIFY_FAILED');

    const r = await buy(c, {
      service: 'ikeja-electric',
      variation: 'prepaid',
      beneficiary: '1111111111111',
      amount: 200_000,
    });
    expect(r.body.transaction).toMatchObject({
      status: 'successful',
      customerName: 'TEST METER CUSTOMER',
      units: 42.5,
      variation: 'Prepaid',
    });
    const token = r.body.transaction.secrets.token;
    expect(token).toMatch(/^\d{20}$/);
    const row = await txn(r.body.transaction.reference);
    expect(row.secrets_enc).not.toContain(token);
    expect(row.provider_response).not.toContain(token);
    expect(lastMessage('+234' + phone.slice(1), 'purchase_success').text).toContain(token);

    const list = await c.get(`${A}/transactions`);
    expect(list.body.items[0]).toMatchObject({
      reference: r.body.transaction.reference,
      secrets: null,
    }); // lists never carry tokens
    const detail = await c.get(`${A}/transactions/${r.body.transaction.reference}`);
    expect(detail.body.transaction.secrets.token).toBe(token);
    expect(detail.body.transaction.events.map((e) => e.status)).toEqual([
      'processing',
      'successful',
    ]);

    const pdf = await c.get(`${A}/transactions/${r.body.transaction.reference}/receipt`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const other = await customer({ balance: 0 });
    expect((await other.c.get(`${A}/transactions/${r.body.transaction.reference}`)).status).toBe(
      404,
    );
  });

  it('sells fixed-price data at the selling price (markup rules), and saves beneficiaries', async () => {
    const admin = await staff(['admin']);
    const rule = await admin.post(`${A}/admin/pricing-rules`, {
      name: 'Data margin',
      kind: 'markup',
      scope: 'global',
      valueType: 'percent',
      value: 200,
    });
    expect(rule.status).toBe(201);
    const { c } = await customer();
    const q = await c.post(`${A}/purchases/quote`, {
      service: 'mtn-data',
      variation: 'mtn-1gb-1000',
    });
    expect(q.body.quote).toMatchObject({ amount: 102_000, total: 102_000 });
    const r = await buy(c, {
      service: 'mtn-data',
      variation: 'mtn-1gb-1000',
      beneficiary: '08011111111',
      saveBeneficiary: true,
      nickname: 'My line',
    });
    expect(r.body.transaction).toMatchObject({
      status: 'successful',
      total: 102_000,
      variation: 'N1000 1.5GB - 30 days',
    });
    const t = await txn(r.body.transaction.reference);
    expect(nums(t)).toMatchObject({ cost: 97_000, profit: 5_000 });
    const sent = mock.state.calls.find(
      (x) => x.path === '/api/pay' && x.body.request_id === t.request_id,
    ).body;
    expect(sent.amount).toBeUndefined(); // fixed plans: VTpass prices it
    const b = await c.get(`${A}/beneficiaries?service=mtn-data`);
    expect(b.body.items[0]).toMatchObject({
      beneficiary: '08011111111',
      nickname: 'My line',
      variation: 'mtn-1gb-1000',
    });
    const renamed = await admin.put(`${A}/admin/pricing-rules/${rule.body.rule.id}`, {
      name: 'Data margin (2%)',
      kind: 'markup',
      scope: 'global',
      valueType: 'percent',
      value: 200,
    });
    expect(renamed.body.rule.name).toBe('Data margin (2%)');
    expect(
      await db('audit_logs')
        .where({ action: 'pricing.rule_update', entity_id: String(rule.body.rule.id) })
        .first(),
    ).toBeTruthy();
    await db('pricing_rules').where({ id: rule.body.rule.id }).update({ is_active: false });

    const snap = await admin.post(`${A}/admin/vtpass/balance/snapshot`);
    expect(snap.status).toBe(200);
    expect(
      await db('audit_logs').where({ action: 'vtpass.balance.snapshot' }).first(),
    ).toBeTruthy();
  });

  it('renews or changes a TV bouquet', async () => {
    const { c } = await customer();
    const renew = await buy(c, {
      service: 'dstv',
      beneficiary: '1212121212',
      subscriptionType: 'renew',
    });
    expect(renew.body.transaction).toMatchObject({
      status: 'successful',
      total: 185_000,
      subscriptionType: 'renew',
      customerName: 'TEST DECODER',
    });
    const change = await buy(c, {
      service: 'dstv',
      beneficiary: '1212121212',
      subscriptionType: 'change',
      variation: 'dstv-compact',
    });
    expect(change.body.transaction).toMatchObject({ status: 'successful', total: 820_000 });
    const sent = mock.state.calls
      .filter((x) => x.path === '/api/pay' && x.body.serviceID === 'dstv')
      .map((x) => x.body);
    expect(sent[0]).toMatchObject({ subscription_type: 'renew', amount: 1850, quantity: 1 });
    expect(sent[1]).toMatchObject({ subscription_type: 'change', variation_code: 'dstv-compact' });
  });

  it('returns exam PINs for education purchases', async () => {
    const { c } = await customer();
    const r = await buy(c, {
      service: 'waec',
      variation: 'waecdirect',
      beneficiary: '08011111111',
      quantity: 2,
    });
    expect(r.body.transaction).toMatchObject({ status: 'successful', total: 180_000, quantity: 2 });
    expect(r.body.transaction.secrets.cards).toHaveLength(2);
  });
});

describe('failures, pending and refunds', () => {
  it('refunds failed purchases automatically', async () => {
    const { c, id, email } = await customer({ balance: 100_000 });
    const r = await buy(c, { service: 'mtn', beneficiary: '08099999999', amount: 50_000 });
    expect(r.body.transaction).toMatchObject({
      status: 'failed',
      message: 'Refunded to your wallet.',
    });
    expect(await balanceOf(id)).toBe(100_000);
    const t = await txn(r.body.transaction.reference);
    expect(
      await db('ledger_transactions')
        .where({ source_type: 'transaction', source_id: t.id })
        .pluck('type'),
    ).toEqual(['purchase', 'refund']);
    expect(lastMessage(email, 'purchase_refunded')).toBeTruthy();
  });

  it.each([
    ['pending answer', SANDBOX.pending, 'delivered', 'successful'],
    ['unexpected response', SANDBOX.unexpected, 'failed', 'failed'],
    ['no response', SANDBOX.noResponse, null, 'successful'],
    ['timeout', SANDBOX.timeout, null, 'successful'],
  ])('%s → pending, then settled by requery', async (_label, meter, settleTo, final) => {
    const { c, id } = await customer({ balance: 1_000_000 });
    const r = await buy(c, {
      service: 'eko-electric',
      variation: 'prepaid',
      beneficiary: meter,
      amount: 100_000,
    });
    expect(r.body.transaction.status).toBe('pending');
    expect(await balanceOf(id)).toBe(900_000); // held while pending
    const t = await txn(r.body.transaction.reference);
    expect(new Date(t.next_requery_at).getTime()).toBeGreaterThan(Date.now() + 20_000); // 30 s backoff

    if (settleTo)
      await request(mock.url).post(`/_mock/settle/${t.request_id}`).send({ status: settleTo });
    await db('transactions')
      .where({ id: t.id })
      .update({ next_requery_at: new Date(Date.now() - 1000) });
    const summary = await requeryDue(db);
    expect(summary.checked).toBeGreaterThanOrEqual(1);
    const after = await txn(t.reference);
    expect(after.status).toBe(final);
    expect(await balanceOf(id)).toBe(final === 'successful' ? 900_000 : 1_000_000);
  });

  it('backs off between requeries while still pending', async () => {
    const { c } = await customer();
    const r = await buy(c, {
      service: 'eko-electric',
      variation: 'prepaid',
      beneficiary: SANDBOX.pending,
      amount: 60_000,
    });
    const t = await txn(r.body.transaction.reference);
    await requeryTransaction(db, t);
    const a1 = await txn(t.reference);
    expect(a1.requery_attempts).toBe(1);
    expect(new Date(a1.next_requery_at).getTime() - Date.now()).toBeGreaterThan(100_000); // 2 min
    await requeryTransaction(db, a1);
    expect((await txn(t.reference)).requery_attempts).toBe(2);
  });

  it('refunds when VTpass never received the request (crash before the call)', async () => {
    const { c, id } = await customer({ balance: 500_000 });
    const r = await buy(c, {
      service: 'eko-electric',
      variation: 'prepaid',
      beneficiary: SANDBOX.pending,
      amount: 60_000,
    });
    const t = await txn(r.body.transaction.reference);
    await db('transactions')
      .where({ id: t.id })
      .update({
        request_id: '202612210000neverSent0',
        provider_called_at: new Date(Date.now() - 5 * 60_000),
      });
    await requeryTransaction(db, await txn(t.reference));
    expect((await txn(t.reference)).status).toBe('failed');
    expect(await balanceOf(id)).toBe(500_000);
  });

  it('settles concurrent requeries exactly once', async () => {
    const { c, id } = await customer({ balance: 500_000 });
    const r = await buy(c, {
      service: 'eko-electric',
      variation: 'prepaid',
      beneficiary: SANDBOX.pending,
      amount: 100_000,
    });
    const t = await txn(r.body.transaction.reference);
    await request(mock.url).post(`/_mock/settle/${t.request_id}`).send({ status: 'delivered' });
    await Promise.all(Array.from({ length: 6 }, () => requeryTransaction(db, t)));
    expect(
      await db('ledger_transactions').where({
        source_type: 'transaction',
        source_id: t.id,
        type: 'settlement',
      }),
    ).toHaveLength(1);
    expect(await balanceOf(id)).toBe(400_000);
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });

  it('webhooks are verified by requery: reversal refunds, a forged "delivered" does not settle', async () => {
    const { c, id } = await customer({ balance: 200_000 });
    const ok = await buy(c, { service: 'mtn', beneficiary: '08011111111', amount: 50_000 });
    const t = await txn(ok.body.transaction.reference);
    const reversal = (
      await request(mock.url).post(`/_mock/settle/${t.request_id}`).send({ status: 'reversed' })
    ).body;
    const hook = await request(app)
      .post(`${A}/webhooks/vtpass`)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ type: 'transaction-update', data: reversal }));
    expect(hook.body).toEqual({ response: 'success' });
    await expect
      .poll(async () => (await txn(t.reference)).status, { timeout: 5000 })
      .toBe('reversed');
    expect(await balanceOf(id)).toBe(200_000);
    expect(
      await db('ledger_transactions')
        .where({ source_type: 'transaction', source_id: t.id })
        .orderBy('id')
        .pluck('type'),
    ).toEqual(['purchase', 'settlement', 'reversal']);

    const p = await buy(c, {
      service: 'eko-electric',
      variation: 'prepaid',
      beneficiary: SANDBOX.pending,
      amount: 60_000,
    });
    const pt = await txn(p.body.transaction.reference);
    const forged = {
      type: 'transaction-update',
      data: {
        code: '000',
        content: { transactions: { status: 'delivered' } },
        requestId: pt.request_id,
      },
    };
    await request(app)
      .post(`${A}/webhooks/vtpass`)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(forged));
    await expect
      .poll(
        async () =>
          (
            await db('payment_gateway_events')
              .where({ gateway: 'vtpass', reference: pt.request_id })
              .first()
          )?.status,
        { timeout: 5000 },
      )
      .toBe('processed');
    expect((await txn(pt.reference)).status).toBe('pending');
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });

  it('a customer can re-check a pending purchase', async () => {
    const { c } = await customer();
    const p = await buy(c, {
      service: 'eko-electric',
      variation: 'prepaid',
      beneficiary: SANDBOX.pending,
      amount: 60_000,
    });
    const t = await txn(p.body.transaction.reference);
    await request(mock.url).post(`/_mock/settle/${t.request_id}`).send({ status: 'delivered' });
    const r = await c.post(`${A}/transactions/${t.reference}/requery`);
    expect(r.body.transaction.status).toBe('successful');
    expect(r.body.transaction.secrets.token).toMatch(/^\d{20}$/);
  });

  it('the requery job runs from hPanel cron and is recorded', async () => {
    const r = await request(app)
      .post('/internal/cron/requery-transactions')
      .set('X-Cron-Secret', env.CRON_SECRET);
    expect(r.status).toBe(200);
    expect(r.body.result).toHaveProperty('checked');
    expect(
      await db('job_runs')
        .where({ job: 'requery-transactions', trigger: 'cron', status: 'completed' })
        .first(),
    ).toBeTruthy();
  });
});

describe('admin: connection, overview, import and reconciliation', () => {
  it('stores VTpass keys encrypted, masks them, and tests the connection', async () => {
    const sa = await staff(['super_admin']);
    const put = await sa.put(`${A}/admin/integrations/vtpass`, {
      enabled: true,
      mode: 'test',
      secrets: {
        apiKey: MOCK_KEYS.apiKey,
        publicKey: MOCK_KEYS.publicKey,
        secretKey: MOCK_KEYS.secretKey,
      },
      public: { preset: 'custom', baseUrl: mock.apiUrl },
    });
    expect(put.status).toBe(200);
    expect(put.body.secrets).toEqual({
      apiKey: '****' + MOCK_KEYS.apiKey.slice(-4),
      publicKey: '****' + MOCK_KEYS.publicKey.slice(-4),
      secretKey: '****' + MOCK_KEYS.secretKey.slice(-4),
    });
    expect(
      (await db('integrations').where({ provider: 'vtpass' }).first()).secret_config,
    ).not.toContain(MOCK_KEYS.secretKey);
    const ok = await sa.post(`${A}/admin/integrations/vtpass/test`, {});
    expect(ok.body).toMatchObject({ ok: true, categories: 6 });
    const bad = await sa.post(`${A}/admin/integrations/vtpass/test`, {
      secrets: { secretKey: 'SK_wrong', publicKey: 'PK_wrong' },
    });
    expect(bad.body).toMatchObject({
      ok: false,
      message: expect.stringMatching(/^VTpass rejected these keys\./),
    });
    const finance = await staff(['finance']);
    expect(
      (
        await finance.put(`${A}/admin/integrations/vtpass`, {
          enabled: true,
          mode: 'test',
          public: { preset: 'sandbox' },
        })
      ).status,
    ).toBe(403);
  });

  it('shows VTpass balance, spend, commission and float coverage', async () => {
    const finance = await staff(['finance']);
    const o = await finance.get(`${A}/admin/vtpass/overview?refresh=1`);
    expect(o.status).toBe(200);
    expect(o.body.balance).toBe(Math.round(mock.state.balance * 100));
    expect(o.body.spent.today.count).toBeGreaterThan(0);
    expect(o.body.commissionTotal).toBeGreaterThan(0);
    expect(o.body.floatCoverage).toBeCloseTo(o.body.balance / o.body.walletsTotal, 5);
    expect(o.body.trend.length).toBeGreaterThan(0);
  });

  it('imports a VTpass CSV export, dedupes re-uploads, and reconciles into four tabs', async () => {
    const finance = await staff(['finance']);
    const { c, id } = await customer({ balance: 1_000_000 });
    const good = await txn(
      (await buy(c, { service: 'mtn', beneficiary: '08011111111', amount: 10_000 })).body
        .transaction.reference,
    );
    const disputed = await txn(
      (await buy(c, { service: 'mtn', beneficiary: '08011111111', amount: 20_000 })).body
        .transaction.reference,
    );
    const missing = await txn(
      (await buy(c, { service: 'mtn', beneficiary: '08011111111', amount: 30_000 })).body
        .transaction.reference,
    );
    await db('transactions')
      .where({ id: missing.id })
      .update({ created_at: new Date(Date.now() - 3_600_000) });
    await db('vtpass_transactions').whereIn('matched_transaction_id', [missing.id]).del();
    await db('vtpass_transactions').whereIn('matched_transaction_id', [good.id, disputed.id]).del();

    const csv = [
      'Transaction ID,Request ID,Product,Phone,Amount,Commission,Total Amount,Status,Date',
      `T-GOOD-1,${good.request_id},MTN Airtime VTU,08011111111,100,3,97,Delivered,21/12/2026 09:00`,
      `T-DISP-1,${disputed.request_id},MTN Airtime VTU,08011111111,200,6,194,Failed,21/12/2026 09:01`,
      'T-EXT-1,202612210900external01,GLO Airtime VTU,08055555555,"1,500",45,1455,Delivered,21/12/2026 09:02',
      'T-BAD-1,,MTN Airtime VTU,08011111111,abc,0,0,Delivered,21/12/2026 09:03',
    ].join('\n');
    const upload = (content) =>
      finance.post(`${A}/admin/vtpass/imports/file`, {
        fileName: 'vtpass-export.csv',
        contentBase64: Buffer.from(content).toString('base64'),
      });
    const p = await upload(csv);
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ totalRows: 4, invalidRows: 1, missingRequired: [] });
    expect(p.body.mapping).toMatchObject({
      provider_transaction_id: 0,
      request_id: 1,
      amount: 4,
      status: 7,
    });
    expect(p.body.preview[2]).toMatchObject({
      amount: 150_000,
      status: 'successful',
      beneficiary: '08055555555',
    });
    const done = await finance.post(`${A}/admin/vtpass/imports/${p.body.runId}/confirm`, {
      mapping: p.body.mapping,
    });
    expect(done.body.counts, JSON.stringify(done.body)).toMatchObject({
      rows: 4,
      inserted: 3,
      invalid: 1,
    });

    const p2 = await upload(csv);
    const again = await finance.post(`${A}/admin/vtpass/imports/${p2.body.runId}/confirm`, {
      mapping: p2.body.mapping,
    });
    expect(again.body.counts).toMatchObject({ inserted: 0, skipped: 3 });

    const tab = async (name) =>
      (await finance.get(`${A}/admin/vtpass/reconciliation?tab=${name}`)).body;
    const mismatch = await tab('mismatch');
    expect(mismatch.items.map((i) => i.reference)).toContain(disputed.reference);
    expect((await tab('matched')).items.map((i) => i.reference)).toContain(good.reference);
    const vtOnly = await tab('vtpass_only');
    const ext = vtOnly.items.find((i) => i.provider_transaction_id === 'T-EXT-1');
    expect(ext).toBeTruthy();
    expect((await tab('platform_only')).items.map((i) => i.reference)).toContain(missing.reference);

    // Actions: refund the disputed order (VTpass says failed), attach the external one, resolve the missing one
    const before = await balanceOf(id);
    const row = mismatch.items.find((i) => i.reference === disputed.reference);
    expect(
      (
        await finance.post(`${A}/admin/vtpass/reconciliation/action`, {
          kind: 'refund',
          vtpassId: row.id,
        })
      ).body.error.code,
    ).toBe('VALIDATION_ERROR');
    // Maker step: a request moves no money.
    const req1 = await finance.post(`${A}/admin/vtpass/reconciliation/action`, {
      kind: 'refund',
      vtpassId: row.id,
      note: 'VTpass shows failed',
    });
    expect(req1.status, JSON.stringify(req1.body)).toBe(201);
    const rr = req1.body.refundRequest;
    expect(nums(rr)).toMatchObject({ status: 'pending', amount: 20_000 });
    expect(await balanceOf(id)).toBe(before);
    expect((await txn(disputed.reference)).status).not.toBe('reversed');
    const dup = await finance.post(`${A}/admin/vtpass/reconciliation/action`, {
      kind: 'refund',
      vtpassId: row.id,
      note: 'again',
    });
    expect(dup.body.error.code).toBe('REFUND_PENDING');

    // The requester can't approve their own request; admin lacks refunds.approve.
    const own = await finance.post(`${A}/admin/vtpass/refund-requests/${rr.id}/approve`, {});
    expect(own.status).toBe(403);
    expect(own.body.error.code).toBe('MAKER_CHECKER');
    const admin = await staff(['admin']);
    expect(
      (await admin.post(`${A}/admin/vtpass/refund-requests/${rr.id}/approve`, {})).status,
    ).toBe(403);
    expect(await balanceOf(id)).toBe(before);

    // Checker step: a second finance member approves → refunded exactly once.
    const checker = await staff(['finance']);
    const queue = await checker.get(`${A}/admin/vtpass/refund-requests`);
    expect(queue.body.data.map((r) => r.id)).toContain(rr.id);
    expect(queue.body.data.find((r) => r.id === rr.id).reference).toBe(disputed.reference);
    const approved = await checker.post(`${A}/admin/vtpass/refund-requests/${rr.id}/approve`, {
      note: 'Confirmed on VTpass',
    });
    expect(approved.body.transaction?.status, JSON.stringify(approved.body)).toBe('reversed');
    expect(approved.body.refundRequest.status).toBe('approved');
    expect(await balanceOf(id)).toBe(before + 20_000);
    const again2 = await checker.post(`${A}/admin/vtpass/refund-requests/${rr.id}/approve`, {});
    expect(again2.body.error.code).toBe('ALREADY_DECIDED');
    expect(await balanceOf(id)).toBe(before + 20_000);
    const twice = await finance.post(`${A}/admin/vtpass/reconciliation/action`, {
      kind: 'refund',
      vtpassId: row.id,
      note: 'again',
    });
    expect(twice.body.error.code).toBe('ALREADY_FINAL');

    // Rejection moves no money and needs a reason.
    const req2 = await finance.post(`${A}/admin/vtpass/reconciliation/action`, {
      kind: 'refund',
      transactionId: good.id,
      note: 'Customer says not received',
    });
    const rr2 = req2.body.refundRequest;
    const balance2 = await balanceOf(id);
    expect(
      (await checker.post(`${A}/admin/vtpass/refund-requests/${rr2.id}/reject`, {})).body.error
        .code,
    ).toBe('VALIDATION_ERROR');
    const rejected = await checker.post(`${A}/admin/vtpass/refund-requests/${rr2.id}/reject`, {
      note: 'VTpass shows delivered',
    });
    expect(rejected.body.refundRequest.status).toBe('rejected');
    expect(rejected.body.transaction.status).toBe('successful');
    expect(await balanceOf(id)).toBe(balance2);
    // Once decided, a fresh request for the same order is allowed again.
    expect(
      (
        await finance.post(`${A}/admin/vtpass/reconciliation/action`, {
          kind: 'refund',
          transactionId: good.id,
          note: 'Second look',
        })
      ).status,
    ).toBe(201);

    const user = await db('users').where({ id }).first('public_id');
    const attach = await finance.post(`${A}/admin/vtpass/reconciliation/action`, {
      kind: 'attach',
      vtpassId: ext.id,
      userId: user.public_id,
      note: 'Bought on VTpass directly',
    });
    expect(attach.body.ok).toBe(true);
    expect(await balanceOf(id)).toBe(before + 20_000); // attaching never moves money
    await finance.post(`${A}/admin/vtpass/reconciliation/action`, {
      kind: 'resolve',
      transactionId: missing.id,
      note: 'Checked on VTpass dashboard',
    });
    expect((await tab('platform_only')).items.map((i) => i.reference)).not.toContain(
      missing.reference,
    );
    expect(
      (await tab('vtpass_only')).items.find((i) => i.provider_transaction_id === 'T-EXT-1'),
    ).toBeUndefined();

    const actions = await db('audit_logs')
      .where('action', 'like', 'reconciliation.%')
      .pluck('action');
    expect(actions).toEqual(
      expect.arrayContaining([
        'reconciliation.refund_request',
        'reconciliation.refund_approve',
        'reconciliation.refund_reject',
        'reconciliation.attach',
        'reconciliation.resolve',
      ]),
    );
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });

  it('imports by requery (our request_ids and pasted ones)', async () => {
    const finance = await staff(['finance']);
    await request(mock.url).post('/_mock/external').send({ requestId: '202612211000pastedId01' });
    const r = await finance.post(`${A}/admin/vtpass/imports/requery`, {
      requestIds: ['202612211000pastedId01', '202612211000doesNotExist'],
      ours: true,
    });
    expect(r.status).toBe(200);
    expect(r.body.counts.found).toBeGreaterThan(2);
    // 'doesNotExist' plus our orders VTpass never received (the unknown-request test)
    expect(r.body.counts.notFound).toBeGreaterThanOrEqual(1);
    const row = await db('vtpass_transactions')
      .where({ request_id: '202612211000pastedId01' })
      .first();
    expect(row).toMatchObject({
      source: 'requery',
      status: 'successful',
      matched_transaction_id: null,
    });
    const runs = await finance.get(`${A}/admin/vtpass/imports`);
    expect(runs.body.items.map((x) => x.kind)).toEqual(
      expect.arrayContaining(['transactions_requery', 'transactions_file', 'catalogue']),
    );
  });

  it('admins toggle services and set price overrides (audited)', async () => {
    const admin = await staff(['admin']);
    const cat = await admin.get(`${A}/admin/catalogue`);
    const glo = cat.body.categories.flatMap((x) => x.services).find((s) => s.code === 'glo');
    expect((await admin.patch(`${A}/admin/services/${glo.id}`, { isActive: false })).status).toBe(
      200,
    );
    expect(
      (await request(app).get(`${A}/catalogue`)).body.categories[0].services.map((s) => s.code),
    ).not.toContain('glo');
    await admin.patch(`${A}/admin/services/${glo.id}`, { isActive: true });
    const insure = cat.body.categories
      .flatMap((x) => x.services)
      .find((s) => s.code === 'ui-insure');
    expect(
      (await admin.patch(`${A}/admin/services/${insure.id}`, { isActive: true })).body.error.code,
    ).toBe('NOT_CONFIGURED');

    const plan = cat.body.categories.flatMap((x) => x.services).find((s) => s.code === 'mtn-data')
      .variations[0];
    await admin.patch(`${A}/admin/variations/${plan.id}`, { priceOverride: 9_500 });
    const live = (await request(app).get(`${A}/catalogue/mtn-data`)).body.service.variations[0];
    expect(live.price).toBe(9_500);
    expect(
      await db('audit_logs').where({ action: 'pricing.variation_update' }).first(),
    ).toBeTruthy();
    const bad = await admin.post(`${A}/admin/pricing-rules`, {
      name: 'Service fee',
      kind: 'fee',
      scope: 'service',
      valueType: 'percent',
      value: 100,
    });
    expect(bad.body.error.details?.fields?.scopeId, JSON.stringify(bad.body)).toBe('Required');
  });
});
