import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { previewCatalogue, confirmCatalogueImport } from '../../src/catalogue/importer.js';
import { setSetting, getSetting } from '../../src/services/settings.js';
import { checkLedgerIntegrity } from '../../src/wallet/ledger.js';
import request from 'supertest';
import { startMockVtpass } from '../mocks/vtpass.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, buy, balanceOf } = fixtures(db, app);
let mock;
let features;

beforeAll(async () => {
  mock = await startMockVtpass({ port: 4197 });
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
  features = await getSetting(db, 'features');
});
afterAll(async () => {
  await setSetting(db, 'features', features);
  await mock?.close();
  await db.destroy();
});

const airtime = (c, amount) =>
  buy(c.c, { service: 'mtn', beneficiary: '08011111111', phone: '08011111111', amount });

describe('loyalty points', () => {
  it('earn nothing while switched off', async () => {
    expect(features.loyalty).toBe(false);
    const c = await customer({ balance: 1_000_000 });
    expect((await airtime(c, 100_000)).status).toBe(201);
    const me = await c.c.get(`${A}/me/loyalty`);
    expect(me.body).toMatchObject({ enabled: false, balance: 0 });
    expect((await c.c.post(`${A}/me/loyalty/redeem`, { points: 200 })).status).toBe(404);
  });

  it('earn on delivered purchases, redeem into the wallet, and reverse with the order', async () => {
    await setSetting(db, 'features', { ...features, loyalty: true });
    await setSetting(db, 'loyalty', { pointsPer100Naira: 1, pointValue: 50, minRedeem: 200 });
    const c = await customer({ balance: 10_000_000 });
    const res = await airtime(c, 2_500_000); // ₦25,000 → 250 points
    expect(res.status).toBe(201);
    let me = (await c.c.get(`${A}/me/loyalty`)).body;
    expect(me).toMatchObject({ enabled: true, balance: 250, worth: 12_500 });
    expect(me.history[0]).toMatchObject({ type: 'earn', points: 250 });

    expect((await c.c.post(`${A}/me/loyalty/redeem`, { points: 100 })).status).toBe(422);
    expect(
      (await c.c.post(`${A}/me/loyalty/redeem`, { points: 900 })).body.error.details.fields.points,
    ).toMatch(/250 points/);
    const before = await balanceOf(c.id);
    const ok = await c.c.post(`${A}/me/loyalty/redeem`, { points: 200 });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ points: 200, value: 10_000 });
    expect(await balanceOf(c.id)).toBe(before + 10_000);
    expect(ok.body.summary.balance).toBe(50);
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);

    // Two redemptions at once can't spend the same points.
    const c2 = await customer({ balance: 10_000_000 });
    await airtime(c2, 2_000_000);
    const both = await Promise.all([
      c2.c.post(`${A}/me/loyalty/redeem`, { points: 200 }),
      c2.c.post(`${A}/me/loyalty/redeem`, { points: 200 }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 422]);

    // The provider reverses the first order: its points are taken back.
    const t = await db('transactions').where({ reference: res.body.transaction.reference }).first();
    const reversal = (
      await request(mock.url).post(`/_mock/settle/${t.request_id}`).send({ status: 'reversed' })
    ).body;
    await request(app)
      .post(`${A}/webhooks/vtpass`)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ type: 'transaction-update', data: reversal }));
    await expect
      .poll(async () => (await db('transactions').where({ id: t.id }).first()).status, {
        timeout: 5000,
      })
      .toBe('reversed');
    me = (await c.c.get(`${A}/me/loyalty`)).body;
    expect(me.balance).toBe(-200); // 50 left − 250 taken back; can't redeem until it recovers
    expect(me.worth).toBe(0);
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);
  });

  it('agents and resellers don’t earn points', async () => {
    const c = await customer({ balance: 5_000_000 });
    await db('users').where({ id: c.id }).update({ tier: 'agent' });
    await airtime(c, 2_000_000);
    expect((await c.c.get(`${A}/me/loyalty`)).body.balance).toBe(0);
  });
});
