import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { setSetting, getSetting } from '../../src/services/settings.js';
import {
  checkLedgerIntegrity,
  ensureWallet,
  postJournal,
  systemAccountId,
} from '../../src/wallet/ledger.js';
import { _resetBanksCache } from '../../src/wallet/withdrawals.js';
import { startMockPaystack } from '../mocks/paystack.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, balanceOf, lastAudit } = fixtures(db, app);
let mock;
let saved;

beforeAll(async () => {
  mock = await startMockPaystack({ port: 4198, secretKey: 'sk_test_mock' });
  saved = await getSetting(db, 'withdrawals');
  // Switched off by default; these tests are about how it works when on.
  await setSetting(db, 'withdrawals', { ...saved, enabled: true });
  _resetBanksCache();
});
afterAll(async () => {
  await setSetting(db, 'withdrawals', saved);
  await mock.close();
  await db.destroy();
});

/** Credit earnings the way referral rewards do. */
async function earn(userId, amount, type = 'referral') {
  const w = await ensureWallet(db, userId);
  await db.transaction(async (trx) =>
    postJournal(trx, {
      type,
      description: 'Test earnings',
      sourceType: 'referral_reward',
      sourceId: Date.now() * 1000 + Math.floor(Math.random() * 1000),
      lines: [
        { accountId: w.account_id, amount },
        { accountId: await systemAccountId(trx, 'promotions'), amount: -amount },
      ],
    }),
  );
}

function webhook(event, data) {
  const body = JSON.stringify({ event, data });
  return request(app)
    .post(`${A}/webhooks/paystack`)
    .set('Content-Type', 'application/json')
    .set('x-paystack-signature', mock.sign(body))
    .send(body);
}

const ask = (c, body = {}) =>
  c.post(`${A}/withdrawals`, {
    bankCode: '058',
    accountNumber: '0123456789',
    amount: 100_000,
    pin: '2580',
    ...body,
  });

describe('withdrawals of earnings', () => {
  it('lets only earnings leave, not money paid in', async () => {
    const u = await customer({ balance: 5_000_000 });
    let me = await u.c.get(`${A}/withdrawals`);
    expect(me.body).toMatchObject({ enabled: true, fee: 5000, min: 100_000, available: 0 });
    const r = await ask(u.c);
    expect(r.status).toBe(422);
    expect(r.body.error.message).toMatch(/don’t have earnings/);

    await earn(u.id, 300_000);
    await earn(u.id, 20_000, 'cashback');
    me = await u.c.get(`${A}/withdrawals`);
    expect(me.body.available).toBe(320_000);
    expect((await ask(u.c, { amount: 316_000 })).body.error.message).toMatch(/up to ₦3,150/);
    expect((await ask(u.c, { amount: 50_000 })).body.error.message).toMatch(/smallest/);
  });

  it('lists banks and resolves the account name', async () => {
    const u = await customer({ balance: 0 });
    const banks = await u.c.get(`${A}/withdrawals/banks`);
    expect(banks.body.items.map((b) => b.code)).toContain('058');
    const ok = await u.c.post(`${A}/withdrawals/resolve`, {
      bankCode: '058',
      accountNumber: '0123456789',
    });
    expect(ok.body).toMatchObject({ bankName: 'Guaranty Trust Bank', accountName: 'ADA OBI TEST' });
    const bad = await u.c.post(`${A}/withdrawals/resolve`, {
      bankCode: '058',
      accountNumber: '0123450000',
    });
    expect(bad.status).toBe(422);
    expect(bad.body.error.details.fields.accountNumber).toMatch(/couldn’t find/);
  });

  it('needs the PIN', async () => {
    const u = await customer({ balance: 0 });
    await earn(u.id, 200_000);
    expect((await ask(u.c, { pin: '1111' })).status).toBe(400);
    expect(await balanceOf(u.id)).toBe(200_000);
  });

  it('holds the money, then pays it by Paystack Transfer when approved', async () => {
    const u = await customer({ balance: 0 });
    await earn(u.id, 500_000);
    const r = await ask(u.c, { amount: 200_000 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'pending', fee: 5000, accountNumber: '******6789' });
    expect(await balanceOf(u.id)).toBe(295_000);
    expect((await u.c.get(`${A}/withdrawals`)).body.available).toBe(295_000);
    expect(await lastAudit('withdrawal.request', r.body.id)).toBeTruthy();

    // A customer can't see or act on the queue; Support can see it but not approve.
    expect((await u.c.get(`${A}/admin/withdrawals`)).status).toBe(403);
    const support = await staff(['support']);
    const list = await support.c.get(`${A}/admin/withdrawals`);
    expect(list.body.items.find((w) => w.id === r.body.id)).toMatchObject({
      accountNumber: '0123456789',
      amount: 200_000,
    });
    expect((await support.c.post(`${A}/admin/withdrawals/${r.body.id}/approve`)).status).toBe(403);

    const fin = await staff(['finance']);
    const ok = await fin.c.post(`${A}/admin/withdrawals/${r.body.id}/approve`);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('processing');
    expect(await lastAudit('withdrawal.approve', r.body.id)).toBeTruthy();
    expect((await fin.c.post(`${A}/admin/withdrawals/${r.body.id}/approve`)).status).toBe(409);

    const t = [...mock.transfers.values()].find((x) => x.reference === r.body.id.toLowerCase());
    expect(t.amount).toBe(200_000);
    expect((await webhook('transfer.success', { ...t, status: 'success' })).status).toBe(200);
    const done = await db('withdrawals').where({ reference: r.body.id }).first();
    expect(done).toMatchObject({ status: 'paid', method: 'paystack' });
    expect(await balanceOf(u.id)).toBe(295_000);
    await expect
      .poll(() => db('notifications').where({ user_id: u.id, type: 'withdrawal.paid' }).first())
      .toBeTruthy();
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });

  it('gives everything back when the transfer fails', async () => {
    const u = await customer({ balance: 0 });
    await earn(u.id, 300_000);
    const r = await ask(u.c, { amount: 150_000, accountNumber: '0123459999' });
    expect(await balanceOf(u.id)).toBe(145_000);
    const fin = await staff(['finance']);
    await fin.c.post(`${A}/admin/withdrawals/${r.body.id}/approve`);
    const t = [...mock.transfers.values()].find((x) => x.reference === r.body.id.toLowerCase());
    await webhook('transfer.failed', { ...t, status: 'failed' });
    expect((await db('withdrawals').where({ reference: r.body.id }).first()).status).toBe('failed');
    expect(await balanceOf(u.id)).toBe(300_000);
    expect((await u.c.get(`${A}/withdrawals`)).body.available).toBe(300_000);
    // A second delivery changes nothing.
    await webhook('transfer.reversed', { ...t, status: 'reversed' });
    expect(await balanceOf(u.id)).toBe(300_000);
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });

  it('stays pending when Paystack asks for an OTP', async () => {
    const u = await customer({ balance: 0 });
    await earn(u.id, 300_000);
    const r = await ask(u.c, { accountNumber: '0123458888' });
    const fin = await staff(['finance']);
    const res = await fin.c.post(`${A}/admin/withdrawals/${r.body.id}/approve`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TRANSFER_OTP');
    expect((await db('withdrawals').where({ reference: r.body.id }).first()).status).toBe(
      'pending',
    );
  });

  it('can be marked paid by hand, or rejected with a reason', async () => {
    const u = await customer({ balance: 0 });
    await earn(u.id, 600_000);
    const a = await ask(u.c, { amount: 200_000 });
    const b = await ask(u.c, { amount: 200_000 });
    const fin = await staff(['finance']);

    expect((await fin.c.post(`${A}/admin/withdrawals/${a.body.id}/paid`, {})).status).toBe(422);
    const paid = await fin.c.post(`${A}/admin/withdrawals/${a.body.id}/paid`, {
      bankReference: 'GTB-889911',
    });
    expect(paid.body).toMatchObject({
      status: 'paid',
      method: 'manual',
      bankReference: 'GTB-889911',
    });
    expect(await lastAudit('withdrawal.paid_manually', a.body.id)).toBeTruthy();

    const rej = await fin.c.post(`${A}/admin/withdrawals/${b.body.id}/reject`, {
      note: 'Account name doesn’t match',
    });
    expect(rej.body).toMatchObject({ status: 'rejected', note: 'Account name doesn’t match' });
    expect(await lastAudit('withdrawal.reject', b.body.id)).toBeTruthy();
    expect(await balanceOf(u.id)).toBe(600_000 - 205_000);
    expect(
      (await fin.c.post(`${A}/admin/withdrawals/${b.body.id}/reject`, { note: 'again' })).status,
    ).toBe(409);
    const mine = (await u.c.get(`${A}/withdrawals`)).body.items;
    expect(mine.map((w) => w.status).sort()).toEqual(['paid', 'rejected']);
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });

  it('follows the admin settings', async () => {
    const u = await customer({ balance: 0 });
    await earn(u.id, 300_000);
    await setSetting(db, 'withdrawals', { enabled: true, fee: 0, min: 10_000, maxPerDay: 50_000 });
    expect((await ask(u.c, { amount: 60_000 })).body.error.message).toMatch(/a day/);
    expect((await ask(u.c, { amount: 20_000 })).status).toBe(201);
    await setSetting(db, 'withdrawals', { ...saved, enabled: false });
    expect((await ask(u.c)).status).toBe(404);
    await setSetting(db, 'withdrawals', saved);
  });
});

describe('switched off', () => {
  it('when off, bootstrap tells the website and app to hide it', async () => {
    await setSetting(db, 'withdrawals', { ...saved, enabled: false });
    try {
      const off = await request(app).get(`${A}/bootstrap`);
      expect(off.body.features.withdrawals).toBe(false);
      // Fees and limits stay private.
      expect(JSON.stringify(off.body)).not.toMatch(/maxPerDay/);
      await setSetting(db, 'withdrawals', { ...saved, enabled: true });
      const on = await request(app).get(`${A}/bootstrap`);
      expect(on.body.features.withdrawals).toBe(true);
    } finally {
      await setSetting(db, 'withdrawals', { ...saved, enabled: true });
    }
  });
});
