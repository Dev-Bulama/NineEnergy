import http from 'node:http';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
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
import { previewCatalogue, confirmCatalogueImport } from '../../src/catalogue/importer.js';
import { maybeRewardReferral } from '../../src/promotions/referrals.js';
import { decideKyc } from '../../src/kyc/index.js';
import { runDueSchedules, sendScheduleReminders } from '../../src/orders/scheduled.js';
import { replyTicket } from '../../src/support/tickets.js';
import { setSetting, getSetting } from '../../src/services/settings.js';
import { startMockVtpass } from '../mocks/vtpass.js';
import { browser, newUser, lastMessage, clearOutbox } from './helpers/client.js';
import { listOutbox } from '../../src/messaging/outbox.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const A = '/api/v1';
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
let mock;
let server;
let base;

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

async function customer({ balance = 2_000_000, name, roles } = {}) {
  const u = newUser(name ? { firstName: name[0], lastName: name[1] } : {});
  const id = await createUser(db, {
    ...u,
    phone: '+234' + u.phone.slice(1),
    verified: true,
    roles,
  });
  await setPin(db, id, '2580');
  if (balance) await fund(id, balance);
  const c = browser(app);
  await c.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
  return { c, id, ...u };
}

async function staff(roles = ['support']) {
  const s = await customer({ balance: 0, roles });
  const setup = await s.c.post(`${A}/account/2fa/totp/setup`);
  await s.c.post(`${A}/account/2fa/totp/enable`, {
    code: new TOTP({ secret: Secret.fromBase32(setup.body.secret) }).generate(),
  });
  return s;
}

const balanceOf = async (id) =>
  Number((await db('wallets').where({ user_id: id }).first()).balance);
const buy = (c, body) =>
  c.post(`${A}/purchases`, {
    pin: '2580',
    service: 'mtn',
    beneficiary: '08011111111',
    amount: 100_000,
    ...body,
  });

beforeAll(async () => {
  mock = await startMockVtpass({ port: 4197 });
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  server.close();
  await mock.close();
  await db.destroy();
});

describe('notifications', () => {
  it('stores purchase outcomes in-app, counts unread, marks read, and streams live (SSE)', async () => {
    const u = await customer();
    // Open the SSE stream first and collect events.
    const events = [];
    const stream = await new Promise((resolve) => {
      const req = http.get(
        `${base}${A}/notifications/stream`,
        {
          headers: {
            Cookie: [...u.c.jar.entries()].map(([n, c]) => `${n}=${c.value}`).join('; '),
          },
        },
        (res) => {
          res.setEncoding('utf8');
          let buf = '';
          res.on('data', (chunk) => {
            buf += chunk;
            for (let i; (i = buf.indexOf('\n\n')) >= 0;) {
              const block = buf.slice(0, i);
              buf = buf.slice(i + 2);
              const ev = block.match(/^event: (.+)$/m)?.[1];
              const data = block.match(/^data: (.+)$/m)?.[1];
              if (ev) events.push({ ev, data: JSON.parse(data) });
            }
          });
          resolve({ res, req });
        },
      );
    });
    expect(stream.res.statusCode).toBe(200);
    expect(stream.res.headers['content-type']).toMatch(/text\/event-stream/);

    const ok = await buy(u.c, {});
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const failed = await buy(u.c, { beneficiary: '08099999999' });
    expect(failed.body.transaction.status).toBe('failed');

    await new Promise((r) => setTimeout(r, 200));
    stream.req.destroy();
    expect(events[0]).toEqual({ ev: 'unread', data: { unread: 0 } });
    const live = events.filter((e) => e.ev === 'notification').map((e) => e.data.type);
    expect(live).toEqual(['purchase_success', 'purchase_refunded']);
    expect(events.at(-1)).toEqual({ ev: 'unread', data: { unread: 2 } });

    const list = await u.c.get(`${A}/notifications`);
    expect(list.body.unread).toBe(2);
    expect(list.body.items[0]).toMatchObject({
      type: 'purchase_refunded',
      category: 'transactions',
      link: `/app/transactions/${failed.body.transaction.reference}`,
      readAt: null,
    });
    const read = await u.c.post(`${A}/notifications/${list.body.items[0].id}/read`);
    expect(read.body.unread).toBe(1);
    // Someone else's notification is not found.
    const other = await customer({ balance: 0 });
    expect((await other.c.post(`${A}/notifications/${list.body.items[1].id}/read`)).status).toBe(
      404,
    );
    expect((await u.c.post(`${A}/notifications/read-all`)).body.unread).toBe(0);
    expect((await u.c.get(`${A}/notifications/unread-count`)).body.unread).toBe(0);
    // Emails still go out with the purchase templates.
    expect(lastMessage(u.email, 'purchase_success')).toBeTruthy();
  });

  it('respects email preferences but always sends security notices', async () => {
    const u = await customer();
    const prefs = await u.c.get(`${A}/notifications/preferences`);
    expect(prefs.body.preferences.transactions).toEqual({ email: true, push: true });
    expect(prefs.body.preferences.promotions.email).toBe(false);
    const saved = await u.c.put(`${A}/notifications/preferences`, {
      preferences: { transactions: { email: false }, bogus: { email: true } },
    });
    expect(saved.body.preferences.transactions.email).toBe(false);
    expect(saved.body.preferences.bogus).toBeUndefined();
    clearOutbox();
    await buy(u.c, {});
    expect(lastMessage(u.email, 'purchase_success')).toBeUndefined();
    expect((await u.c.get(`${A}/notifications`)).body.items[0].type).toBe('purchase_success');
  });

  it('warns once when the wallet runs low', async () => {
    const u = await customer({ balance: 150_000 }); // ₦1,500; threshold ₦500
    await buy(u.c, {}); // → ₦500 left: not below
    await buy(u.c, { amount: 10_000 }); // → ₦400
    await buy(u.c, { amount: 10_000 }); // → ₦300, already warned
    const types = (await u.c.get(`${A}/notifications`)).body.items.map((n) => n.type);
    expect(types.filter((t) => t === 'low_balance')).toHaveLength(1);
  });
});

describe('dashboard', () => {
  it('summarises balance, stats, limits and recent orders', async () => {
    const u = await customer();
    await buy(u.c, {});
    await buy(u.c, { amount: 50_000 });
    await buy(u.c, { beneficiary: '08099999999' });
    const d = await u.c.get(`${A}/dashboard`);
    expect(d.status).toBe(200);
    expect(d.body.balance).toBe(2_000_000 - 150_000);
    expect(d.body.stats).toMatchObject({
      totalTransactions: 3,
      successRate: 66.7,
      totalSpent: 150_000,
    });
    expect(d.body.limits).toMatchObject({ tier: 1, spentToday: 150_000 });
    expect(d.body.recent).toHaveLength(3);
    expect(d.body.recent[0].status).toBe('failed');
    expect(d.body.unread).toBe(3);
  });
});

describe('promo codes and cashback', () => {
  it('applies a promo code at checkout, enforces limits, and releases it on refund', async () => {
    await db('promo_codes').insert({
      code: 'SAVE10',
      value_type: 'percent',
      value: 1000,
      max_discount: 15_000,
      min_amount: 50_000,
      per_user_limit: 1,
      usage_limit: 100,
    });
    const u = await customer();
    const q = await u.c.post(`${A}/purchases/quote`, {
      service: 'mtn',
      beneficiary: '08011111111',
      amount: 100_000,
      promoCode: 'save10',
    });
    expect(q.body.quote, JSON.stringify(q.body)).toMatchObject({
      total: 90_000,
      promoDiscount: 10_000,
      promo: { code: 'SAVE10', discount: 10_000 },
    });
    const low = await u.c.post(`${A}/purchases/quote`, {
      service: 'mtn',
      amount: 20_000,
      promoCode: 'SAVE10',
    });
    expect(low.body.error.details.fields.promoCode).toMatch(/at least ₦500/);
    const bad = await u.c.post(`${A}/purchases/quote`, {
      service: 'mtn',
      amount: 100_000,
      promoCode: 'NOPE',
    });
    expect(bad.body.error.details.fields.promoCode).toBe('That promo code isn’t valid.');

    // A failed purchase refunds what was paid and frees the code for another try.
    const before = await balanceOf(u.id);
    const f = await buy(u.c, { beneficiary: '08099999999', promoCode: 'SAVE10' });
    expect(f.body.transaction).toMatchObject({ status: 'failed' });
    expect(await balanceOf(u.id)).toBe(before);
    expect((await db('promo_redemptions').where({ user_id: u.id }).first()).status).toBe(
      'released',
    );

    const ok = await buy(u.c, { amount: 200_000, promoCode: 'SAVE10' });
    expect(ok.body.transaction).toMatchObject({ status: 'successful', total: 185_000 });
    expect(await balanceOf(u.id)).toBe(before - 185_000);
    const row = await db('transactions')
      .where({ reference: ok.body.transaction.reference })
      .first();
    expect(Number(row.promo_discount)).toBe(15_000); // capped
    const again = await buy(u.c, { promoCode: 'SAVE10' });
    expect(again.body.error.code).toBe('VALIDATION_ERROR');
    expect(again.body.error.details.fields.promoCode).toBe('You’ve already used this promo code.');
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });

  it('credits cashback after delivery, once, from the most specific rule', async () => {
    const airtime = await db('service_categories').where({ slug: 'airtime' }).first('id');
    const mtn = await db('services').where({ code: 'mtn' }).first('id');
    const [r1] = await db('cashback_rules').insert({
      name: 'All airtime 1%',
      category_id: airtime.id,
      percent_bp: 100,
    });
    const [r2] = await db('cashback_rules').insert({
      name: 'MTN 2%, max ₦10',
      service_id: mtn.id,
      percent_bp: 200,
      cap: 1_000,
    });
    const u = await customer();
    const before = await balanceOf(u.id);
    const ok = await buy(u.c, { amount: 100_000 });
    const t = await db('transactions').where({ reference: ok.body.transaction.reference }).first();
    expect(Number(t.cashback)).toBe(1_000); // 2% of ₦1,000 = ₦20, capped at ₦10
    expect(await balanceOf(u.id)).toBe(before - 100_000 + 1_000);
    const glo = await buy(u.c, { service: 'glo', amount: 100_000 });
    const g = await db('transactions').where({ reference: glo.body.transaction.reference }).first();
    expect(Number(g.cashback)).toBe(1_000); // 1% category rule
    const types = (await u.c.get(`${A}/notifications`)).body.items.map((n) => n.type);
    expect(types.filter((x) => x === 'cashback')).toHaveLength(2);
    const failed = await buy(u.c, { beneficiary: '08099999999' });
    const f = await db('transactions')
      .where({ reference: failed.body.transaction.reference })
      .first();
    expect(Number(f.cashback)).toBe(0);
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
    await db('cashback_rules').whereIn('id', [r1, r2]).del();
  });
});

describe('referrals', () => {
  it('pays the referrer once, on the referee’s first qualifying funding', async () => {
    const referrer = await customer({ balance: 0 });
    const referee = await customer({ balance: 0 });
    await db('users').where({ id: referee.id }).update({ referred_by: referrer.id });
    expect(await maybeRewardReferral(db, referee.id, 'first_funding', 50_000)).toBeNull(); // < ₦1,000
    expect(await maybeRewardReferral(db, referee.id, 'first_purchase', 500_000)).toBeNull(); // wrong trigger
    const first = await maybeRewardReferral(db, referee.id, 'first_funding', 200_000);
    expect(first).toMatchObject({ a: 10_000, b: 0 });
    expect(await maybeRewardReferral(db, referee.id, 'first_funding', 200_000)).toBeNull();
    expect(await balanceOf(referrer.id)).toBe(10_000);
    const s = await referrer.c.get(`${A}/referrals`);
    expect(s.body).toMatchObject({ joined: 1, rewarded: 1, earned: 10_000 });
    expect(s.body.history[0].name).toBe('Test U.');
    expect(s.body.code).toMatch(/^[A-Z0-9]+$/);
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });
});

describe('KYC tiers and limits', () => {
  it('enforces the tier daily limit and lifts it after BVN verification', async () => {
    const saved = await getSetting(db, 'kyc.tiers');
    await setSetting(db, 'kyc.tiers', {
      ...saved,
      1: { ...saved[1], dailyLimit: 250_000 },
      2: { ...saved[2], dailyLimit: 1_000_000 },
    });
    try {
      const u = await customer({ name: ['Test', 'User'] });
      await buy(u.c, { amount: 200_000 });
      const over = await buy(u.c, { amount: 100_000 });
      expect(over.status).toBe(422);
      expect(over.body.error.code).toBe('DAILY_LIMIT');
      expect(over.body.error.message).toMatch(/₦500\.00 more today/);
      // Refunded orders don't count towards the limit.
      await buy(u.c, { amount: 50_000, beneficiary: '08099999999' });
      expect((await buy(u.c, { amount: 50_000 })).body.transaction.status).toBe('successful');

      // Name mismatch fails (sandbox BVN belongs to Ada Okafor).
      const mismatch = await u.c.post(`${A}/kyc/tier2`, {
        idType: 'bvn',
        idNumber: '22222222222',
        dateOfBirth: '1990-01-01',
      });
      expect(mismatch.body.error.code).toBe('KYC_FAILED');
      expect(mismatch.body.error.message).toMatch(/doesn’t match your account name/);
      const unknown = await u.c.post(`${A}/kyc/tier2`, {
        idType: 'nin',
        idNumber: '12345678901',
        dateOfBirth: '1990-01-01',
      });
      expect(unknown.body.error.message).toMatch(/couldn’t find that NIN/);

      const ada = await customer({ name: ['Ada', 'Okafor'] });
      await buy(ada.c, { amount: 200_000 });
      expect((await buy(ada.c, { amount: 100_000 })).body.error.code).toBe('DAILY_LIMIT');
      const wrongDob = await ada.c.post(`${A}/kyc/tier2`, {
        idType: 'bvn',
        idNumber: '22222222222',
        dateOfBirth: '1991-01-01',
      });
      expect(wrongDob.body.error.message).toMatch(/date of birth/);
      const ok = await ada.c.post(`${A}/kyc/tier2`, {
        idType: 'bvn',
        idNumber: '22222222222',
        dateOfBirth: '1990-01-01',
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect((await buy(ada.c, { amount: 100_000 })).body.transaction.status).toBe('successful');
      const status = await ada.c.get(`${A}/kyc`);
      expect(status.body).toMatchObject({ tier: 2, tier2: { status: 'verified', last4: '2222' } });
      expect(JSON.stringify(status.body)).not.toContain('22222222222');
      const stored = await db('kyc_submissions')
        .where({ user_id: ada.id, status: 'verified' })
        .first();
      expect(stored.id_number_enc).not.toContain('2222222');

      // Verified names are locked; one ID can't verify a second account.
      const rename = await ada.c.patch(`${A}/profile`, { firstName: 'Adaeze' });
      expect(rename.body.error.code).toBe('NAME_LOCKED');
      const twin = await customer({ name: ['Ada', 'Okafor'] });
      const dup = await twin.c.post(`${A}/kyc/tier2`, {
        idType: 'bvn',
        idNumber: '22222222222',
        dateOfBirth: '1990-01-01',
      });
      expect(dup.body.error.message).toMatch(/already linked to another account/);

      // Tier 3: address + ID document, reviewed by a different staff member.
      const pdf = Buffer.from('%PDF-1.4\n%fake test pdf\n').toString('base64');
      const notAnImage = await ada.c.post(`${A}/kyc/tier3`, {
        address: '12 Marina Road',
        city: 'Lagos',
        state: 'Lagos',
        idType: 'passport',
        document: { fileName: 'id.exe', contentBase64: Buffer.from('MZ....').toString('base64') },
      });
      expect(notAnImage.body.error.details.fields.document).toMatch(/JPG, PNG, WebP or PDF/);
      const t3 = await ada.c.post(`${A}/kyc/tier3`, {
        address: '12 Marina Road',
        city: 'Lagos',
        state: 'Lagos',
        idType: 'passport',
        document: { fileName: 'passport.pdf', contentBase64: pdf },
      });
      expect(t3.status, JSON.stringify(t3.body)).toBe(201);
      const sub = await db('kyc_submissions').where({ user_id: ada.id, tier: 3 }).first();
      await expect(decideKyc(db, sub.id, { approve: true }, { id: ada.id })).rejects.toMatchObject({
        code: 'MAKER_CHECKER',
      });
      const reviewer = await staff(['support']);
      await decideKyc(db, sub.id, { approve: true }, { id: reviewer.id });
      expect((await ada.c.get(`${A}/kyc`)).body.tier).toBe(3);
      await expect(
        decideKyc(db, sub.id, { approve: false }, { id: reviewer.id }),
      ).rejects.toMatchObject({ code: 'ALREADY_DECIDED' });
    } finally {
      await setSetting(db, 'kyc.tiers', saved);
    }
  });

  it('caps the wallet balance for card funding by tier', async () => {
    const u = await customer({ balance: 29_900_000 }); // ₦299,000 of a ₦300,000 Tier 1 cap
    const r = await u.c.post(`${A}/wallet/fund`, { amount: 500_000 });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('BALANCE_LIMIT');
    expect(r.body.error.details.fields.amount).toBe('You can add up to ₦1,000.00');
  });
});

describe('profile, avatar, deletion request, beneficiaries', () => {
  it('edits the profile and photo; deletion requests need the password and can be cancelled', async () => {
    const u = await customer();
    const p = await u.c.patch(`${A}/profile`, { firstName: 'Bola', city: 'Abuja' });
    expect(p.body.user.firstName).toBe('Bola');
    expect((await u.c.get(`${A}/profile`)).body.profile.city).toBe('Abuja');

    const notImage = await u.c.put(`${A}/account/avatar`, {
      fileName: 'a.pdf',
      contentBase64: Buffer.from('%PDF-1.4 x').toString('base64'),
    });
    expect(notImage.body.error.details.fields.avatar).toMatch(/JPG, PNG or WebP/);
    const av = await u.c.put(`${A}/account/avatar`, { fileName: 'me.png', contentBase64: PNG });
    expect(av.body.avatarUrl).toMatch(/^\/api\/v1\/account\/avatar\?v=/);
    const img = await u.c.get(`${A}/account/avatar`);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cache-control']).toBe('private, no-store');
    expect((await u.c.get(`${A}/account/me`)).body.user.avatarUrl).toBe(av.body.avatarUrl);
    expect((await u.c.del(`${A}/account/avatar`)).status).toBe(204);
    expect((await u.c.get(`${A}/account/avatar`)).status).toBe(404);

    // A second, customer-side photo (for staff accounts) is kept apart from the main one.
    const main = await u.c.put(`${A}/account/avatar`, {
      fileName: 'admin.png',
      contentBase64: PNG,
    });
    const cust = await u.c.put(`${A}/account/avatar?kind=customer`, {
      fileName: 'me.png',
      contentBase64: PNG,
    });
    expect(cust.body.avatarUrl).toMatch(/^\/api\/v1\/account\/avatar\?kind=customer&v=/);
    const me = (await u.c.get(`${A}/account/me`)).body.user;
    expect(me.avatarUrl).toBe(main.body.avatarUrl);
    expect(me.customerAvatarUrl).toBe(cust.body.avatarUrl);
    expect((await u.c.get(`${A}/account/avatar?kind=customer`)).status).toBe(200);
    expect((await u.c.del(`${A}/account/avatar?kind=customer`)).status).toBe(204);
    const after = (await u.c.get(`${A}/account/me`)).body.user;
    expect(after.customerAvatarUrl).toBeNull();
    expect(after.avatarUrl).toBe(main.body.avatarUrl);
    await u.c.del(`${A}/account/avatar`);

    const wrong = await u.c.post(`${A}/account/deletion`, { password: 'nope', reason: 'x' });
    expect(wrong.body.error.code).toBe('PASSWORD_INVALID');
    const del = await u.c.post(`${A}/account/deletion`, { password: u.password, reason: 'Moving' });
    expect(del.status).toBe(201);
    expect(
      (await db('account_deletion_requests').where({ user_id: u.id }).first()).wallet_balance,
    ).toBe('2000000');
    expect((await u.c.post(`${A}/account/deletion`, { password: u.password })).status).toBe(409);
    expect((await u.c.del(`${A}/account/deletion`)).body.status).toBe('cancelled');
    expect((await u.c.get(`${A}/account/me`)).body.user.deletionRequestedAt).toBeNull();
    const audits = await db('audit_logs')
      .where('action', 'like', 'account.deletion%')
      .orderBy('id', 'desc')
      .limit(2)
      .pluck('action');
    expect(audits).toEqual(['account.deletion_cancel', 'account.deletion_request']);
  });

  it('adds, renames and deletes beneficiaries (meters are verified)', async () => {
    const u = await customer();
    expect(
      (await u.c.post(`${A}/beneficiaries`, { service: 'mtn', beneficiary: '12345' })).status,
    ).toBe(422);
    expect(
      (
        await u.c.post(`${A}/beneficiaries`, {
          service: 'mtn',
          beneficiary: '0801 111 1111',
          nickname: 'Mum',
        })
      ).status,
    ).toBe(201);
    const meter = await u.c.post(`${A}/beneficiaries`, {
      service: 'ikeja-electric',
      beneficiary: '1111111111111',
      variation: 'prepaid',
    });
    expect(meter.status, JSON.stringify(meter.body)).toBe(201);
    expect(meter.body.customerName).toBeTruthy();
    const list = (await u.c.get(`${A}/beneficiaries`)).body.items;
    expect(list.map((b) => b.beneficiary).sort()).toEqual(['08011111111', '1111111111111']);
    const mum = list.find((b) => b.nickname === 'Mum');
    expect((await u.c.patch(`${A}/beneficiaries/${mum.id}`, { nickname: 'Mama' })).status).toBe(
      200,
    );
    const other = await customer({ balance: 0 });
    expect((await other.c.patch(`${A}/beneficiaries/${mum.id}`, { nickname: 'x' })).status).toBe(
      404,
    );
    expect((await u.c.del(`${A}/beneficiaries/${mum.id}`)).status).toBe(204);
  });
});

describe('scheduled purchases', () => {
  it('runs due schedules through the normal purchase path, once per run, and skips when short', async () => {
    const u = await customer({ balance: 150_000 });
    const body = {
      service: 'mtn',
      beneficiary: '08011111111',
      amount: 100_000,
      frequency: 'monthly',
      dayOfMonth: 1,
      timeOfDay: '08:00',
      label: 'Mum’s airtime',
    };
    expect((await u.c.post(`${A}/scheduled-purchases`, { ...body, pin: '1111' })).status).toBe(400);
    const noDay = await u.c.post(`${A}/scheduled-purchases`, {
      ...body,
      dayOfMonth: undefined,
      pin: '2580',
    });
    expect(noDay.body.error.details.fields.dayOfMonth).toBe('Choose a day');
    const c = await u.c.post(`${A}/scheduled-purchases`, { ...body, pin: '2580' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    const s = c.body.schedule;
    expect(s).toMatchObject({ frequency: 'monthly', dayOfMonth: 1, status: 'active' });
    // Next run: 1st of a month at 08:00 Lagos (07:00 UTC).
    const next = new Date(s.nextRunAt);
    expect([next.getUTCDate(), next.getUTCHours()]).toEqual([1, 7]);

    // Make it due and run the job twice: one purchase.
    await db('scheduled_purchases')
      .where({ id: s.id })
      .update({ next_run_at: new Date(Date.now() - 60_000) });
    const r1 = await runDueSchedules(db);
    expect(r1).toMatchObject({ due: 1, successful: 1 });
    expect((await runDueSchedules(db)).due).toBe(0);
    const t = await db('transactions').where({ scheduled_purchase_id: s.id });
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ channel: 'schedule', status: 'successful' });
    const after = (await u.c.get(`${A}/scheduled-purchases`)).body.items[0];
    expect(after).toMatchObject({ lastResult: 'successful', runCount: 1, status: 'active' });
    expect(new Date(after.nextRunAt) > new Date()).toBe(true);

    // ₦500 left, ₦1,000 needed: skipped with a notification, no money moved.
    await db('scheduled_purchases')
      .where({ id: s.id })
      .update({ next_run_at: new Date(Date.now() - 60_000) });
    expect(await runDueSchedules(db)).toMatchObject({ skipped: 1 });
    expect(await balanceOf(u.id)).toBe(50_000);
    const n = (await u.c.get(`${A}/notifications`)).body.items[0];
    expect(n).toMatchObject({ type: 'scheduled_purchase', title: 'Scheduled purchase skipped' });

    // Reminder before the next run, sent once.
    await db('scheduled_purchases')
      .where({ id: s.id })
      .update({ next_run_at: new Date(Date.now() + 3_600_000) });
    expect((await sendScheduleReminders(db)).reminded).toBeGreaterThanOrEqual(1);
    expect((await sendScheduleReminders(db)).reminded).toBe(0);

    // Pause → not run; cancel → gone from the list.
    await u.c.patch(`${A}/scheduled-purchases/${s.id}`, { status: 'paused' });
    await db('scheduled_purchases')
      .where({ id: s.id })
      .update({ next_run_at: new Date(Date.now() - 60_000) });
    expect((await runDueSchedules(db)).due).toBe(0);
    await u.c.patch(`${A}/scheduled-purchases/${s.id}`, { status: 'cancelled' });
    expect((await u.c.get(`${A}/scheduled-purchases`)).body.items).toHaveLength(0);
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });

  it('one-off schedules complete after their run', async () => {
    const u = await customer();
    const tomorrow = new Date(Date.now() + 86_400_000 + 3_600_000).toISOString().slice(0, 10);
    const c = await u.c.post(`${A}/scheduled-purchases`, {
      service: 'mtn',
      beneficiary: '08011111111',
      amount: 50_000,
      frequency: 'once',
      startDate: tomorrow,
      timeOfDay: '10:30',
      pin: '2580',
    });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    await db('scheduled_purchases')
      .where({ id: c.body.schedule.id })
      .update({ next_run_at: new Date(Date.now() - 1000) });
    await runDueSchedules(db);
    const s = (await u.c.get(`${A}/scheduled-purchases`)).body.items[0];
    expect(s).toMatchObject({ status: 'completed', nextRunAt: null, lastResult: 'successful' });
  });
});

describe('support tickets', () => {
  it('opens a ticket about an order with an attachment; staff replies notify the customer', async () => {
    const u = await customer();
    const order = await buy(u.c, {});
    const bad = await u.c.post(`${A}/support/tickets`, {
      subject: 'Wrong order',
      category: 'transaction',
      transactionReference: 'TXN-NOT-MINE',
      message: 'This order did not arrive on my line.',
    });
    expect(bad.body.error.details.fields.transactionReference).toBeTruthy();
    const t = await u.c.post(`${A}/support/tickets`, {
      subject: 'Airtime not received',
      category: 'transaction',
      transactionReference: order.body.transaction.reference,
      message: 'I bought ₦1,000 airtime but it did not arrive.',
      attachments: [{ fileName: 'screenshot.png', contentBase64: PNG }],
    });
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    const ticket = t.body.ticket;
    expect(ticket).toMatchObject({
      status: 'awaiting_support',
      transactionReference: order.body.transaction.reference,
    });
    expect(ticket.reference).toMatch(/^TKT-[0-9A-F]{7}$/);
    const att = ticket.messages[0].attachments[0];
    expect(att).toMatchObject({ name: 'screenshot.png', mime: 'image/png' });
    expect((await u.c.get(`${A}/uploads/${att.id}`)).headers['content-type']).toBe('image/png');
    const stranger = await customer({ balance: 0 });
    expect((await stranger.c.get(`${A}/uploads/${att.id}`)).status).toBe(404);
    expect((await stranger.c.get(`${A}/support/tickets/${ticket.reference}`)).status).toBe(404);

    const agent = await staff(['support']);
    expect((await agent.c.get(`${A}/uploads/${att.id}`)).status).toBe(200);
    await replyTicket(
      db,
      { id: agent.id },
      ticket.reference,
      { message: 'We’ve resent it. Please check now.' },
      { staff: true },
    );
    const view = (await u.c.get(`${A}/support/tickets/${ticket.reference}`)).body.ticket;
    expect(view.status).toBe('awaiting_customer');
    expect(view.messages[1]).toMatchObject({ fromStaff: true, author: 'Support team' });
    // Other notifications about the ticket are written in the background, so don't rely on order.
    const notes = (await u.c.get(`${A}/notifications`)).body.items;
    expect(notes.find((n) => n.type === 'ticket_reply')).toMatchObject({
      type: 'ticket_reply',
      link: `/app/support/${ticket.reference}`,
    });
    await u.c.post(`${A}/support/tickets/${ticket.reference}/messages`, {
      message: 'Got it, thanks!',
    });
    expect((await u.c.get(`${A}/support/tickets`)).body.items[0].status).toBe('awaiting_support');
    await u.c.post(`${A}/support/tickets/${ticket.reference}/close`);
    const closed = await u.c.post(`${A}/support/tickets/${ticket.reference}/messages`, {
      message: 'One more thing',
    });
    expect(closed.body.error.code).toBe('TICKET_CLOSED');
    expect(listOutbox({ to: u.email }).some((m) => m.template === 'notice')).toBe(true);
  });
});
