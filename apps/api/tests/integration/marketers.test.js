import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { previewCatalogue, confirmCatalogueImport } from '../../src/catalogue/importer.js';
import { getSetting, setSetting } from '../../src/services/settings.js';
import { maybeRewardReferral } from '../../src/promotions/referrals.js';
import { startMockVtpass } from '../mocks/vtpass.js';
import { browser, newUser } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, buy, lastAudit } = fixtures(db, app);
let mock;
let saved;

beforeAll(async () => {
  mock = await startMockVtpass({ port: 4197 });
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
  saved = await getSetting(db, 'marketers');
});
afterAll(async () => {
  await setSetting(db, 'marketers', saved);
  await mock?.close();
  await db.destroy();
});

const airtime = (c) =>
  buy(c, { service: 'mtn', beneficiary: '08011111111', phone: '08011111111', amount: 10_000 });
const join = (c, body = {}) =>
  c.post(`${A}/marketer/join`, { state: 'Kano', acceptTerms: true, ...body });

/** A customer who has bought something, then joined as a marketer. */
async function marketer() {
  const u = await customer({ balance: 100_000 });
  expect((await airtime(u.c)).status).toBe(201);
  const res = await join(u.c);
  expect(res.status).toBe(201);
  return { ...u, code: res.body.code };
}

async function signUpCustomer(code) {
  const c = browser(app);
  const u = { ...newUser(), referralCode: code, acceptTerms: true };
  const res = await c.post(`${A}/auth/signup`, u);
  return { c, res, u };
}

describe('marketers', () => {
  it('only customers who have made purchases can join', async () => {
    expect(saved).toMatchObject({ enabled: true, minPurchases: 1 });
    const u = await customer({ balance: 100_000 });
    let me = await u.c.get(`${A}/marketer/me`);
    expect(me.body).toMatchObject({ isMarketer: false, eligible: false, purchases: 0 });
    const early = await join(u.c);
    expect(early.status).toBe(422);
    expect(early.body.error.message).toMatch(/1 more successful purchase/);

    expect((await airtime(u.c)).status).toBe(201);
    expect((await join(u.c, { state: '' })).status).toBe(422);
    const ok = await join(u.c);
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ isMarketer: true, state: 'Kano', counts: { total: 0 } });
    expect(ok.body.code).toMatch(/^MK[A-Z2-9]{6}$/);
    expect(await lastAudit('marketer.join', null)).toBeTruthy();
    expect((await join(u.c)).status).toBe(409);
    // Still a customer, now also a marketer.
    me = await u.c.get(`${A}/auth/me`);
    expect(me.body.user.roles).toEqual(expect.arrayContaining(['customer', 'marketer']));
  });

  it('follows the admin setting for how many purchases are needed', async () => {
    await setSetting(db, 'marketers', { enabled: true, minPurchases: 2 });
    const u = await customer({ balance: 100_000 });
    await airtime(u.c);
    expect((await join(u.c)).status).toBe(422);
    await airtime(u.c);
    expect((await join(u.c)).status).toBe(201);
    await setSetting(db, 'marketers', { enabled: false, minPurchases: 1 });
    const v = await customer({ balance: 100_000 });
    await airtime(v.c);
    expect((await join(v.c)).status).toBe(404);
    await setSetting(db, 'marketers', saved);
  });

  it('records who a marketer brought, and when; customer referrals are unchanged', async () => {
    const m = await marketer();
    const one = await signUpCustomer(m.code);
    expect(one.res.status).toBe(201);
    const two = await signUpCustomer(m.code.toLowerCase());
    expect(two.res.status).toBe(201);
    const rows = await db('users')
      .whereIn('email', [one.u.email, two.u.email])
      .select('marketer_id', 'referred_by');
    expect(new Set(rows.map((r) => r.marketer_id)).size).toBe(1);
    expect(rows.every((r) => r.marketer_id && r.referred_by === null)).toBe(true);

    let me = (await m.c.get(`${A}/marketer/me`)).body;
    expect(me.counts).toMatchObject({ total: 2, active: 0, pending: 2, today: 2 });
    expect(me.items[0].name).toBe(`${two.u.firstName} ${two.u.lastName[0]}.`);
    expect(me.items[0]).not.toHaveProperty('email');

    // The marketer's own referral code is still an ordinary customer referral.
    const own = (await db('users').where({ id: m.id }).first('referral_code')).referral_code;
    const ref = await signUpCustomer(own);
    expect(ref.res.status).toBe(201);
    const r = await db('users').where({ email: ref.u.email }).first('marketer_id', 'referred_by');
    expect(r.marketer_id).toBeNull();
    expect(Number(r.referred_by)).toBe(m.id);
    me = (await m.c.get(`${A}/marketer/me`)).body;
    expect(me.counts.total).toBe(2);
    // …but marketers earn no referral bonus from it.
    const refId = (await db('users').where({ email: ref.u.email }).first('id')).id;
    const before = (await m.c.get(`${A}/wallet`)).body.balance;
    const reward = await maybeRewardReferral(db, refId, 'first_funding', 500_000);
    expect(reward).toMatchObject({ a: 0 });
    const row = await db('referral_rewards').where({ referee_id: refId }).first();
    expect(row).toMatchObject({ status: 'skipped', note: 'Marketers get no referral bonus' });
    expect(Number(row.referrer_amount)).toBe(0);
    expect((await m.c.get(`${A}/wallet`)).body.balance).toBe(before);

    expect((await signUpCustomer('MKNOPE22')).res.status).toBe(422);
  });

  it('lets admins see each marketer’s customers, export them and suspend the marketer', async () => {
    const m = await marketer();
    const brought = await signUpCustomer(m.code);
    const admin = await staff(['admin']);
    const support = await staff(['support']);
    expect((await support.c.get(`${A}/admin/marketers`)).status).toBe(403);

    const list = await admin.c.get(`${A}/admin/marketers?q=${m.code}`);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ code: m.code, signups: 1, email: m.email });
    const id = list.body.items[0].id;

    const detail = await admin.c.get(`${A}/admin/marketers/${id}`);
    expect(detail.body.counts).toMatchObject({ total: 1, active: 0, pending: 1 });
    expect(detail.body.signups.items[0]).toMatchObject({
      email: brought.u.email,
      purchases: 0,
      spent: 0,
      walletBalance: 0,
      active: false,
    });
    expect(detail.body.signups.items[0].joinedAt).toBeTruthy();
    const future = await admin.c.get(`${A}/admin/marketers/${id}?from=2099-01-01`);
    expect(future.body.signups.total).toBe(0);

    const csv = await admin.c.get(`${A}/admin/marketers/${id}/signups.csv`);
    expect(csv.text).toContain(brought.u.email);
    expect(await lastAudit('marketer.export', id)).toBeTruthy();

    const userId = (await db('users').where({ email: brought.u.email }).first('public_id'))
      .public_id;
    const u = await admin.c.get(`${A}/admin/users/${userId}`);
    expect(u.body.user.marketer).toMatchObject({ id, code: m.code });

    const off = await admin.c.put(`${A}/admin/marketers/${id}`, { status: 'suspended' });
    expect(off.body.status).toBe('suspended');
    expect(await lastAudit('marketer.update', id)).toBeTruthy();
    expect((await signUpCustomer(m.code)).res.status).toBe(422);
  });
});
