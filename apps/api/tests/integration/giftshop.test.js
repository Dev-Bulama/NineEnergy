import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { previewCatalogue, confirmCatalogueImport } from '../../src/catalogue/importer.js';
import { startMockVtpass } from '../mocks/vtpass.js';
import { getSetting, setSetting } from '../../src/services/settings.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, buy, balanceOf, lastAudit } = fixtures(db, app);
let mock;
let admin;

beforeAll(async () => {
  mock = await startMockVtpass({ port: 4197 });
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
  admin = await staff(['admin']);
});
afterAll(async () => {
  await mock?.close();
  await db.destroy();
});

const airtime = (c) => buy(c, { amount: 10_000 });
const newItem = (body) => admin.c.post(`${A}/admin/gift-shop/items`, { isActive: true, ...body });
const claims = (q = '') => admin.c.get(`${A}/admin/gift-shop/redemptions${q}`);

/** A customer with `n` successful purchases (n gift points). */
async function shopper(n) {
  const u = await customer({ balance: 1_000_000 });
  for (let i = 0; i < n; i++) expect((await airtime(u.c)).status).toBe(201);
  return u;
}

describe('gift shop', () => {
  it('earns 1 point per successful purchase; failed purchases earn nothing', async () => {
    const u = await shopper(2);
    // A number the sandbox fails: refunded, no point.
    const failed = await buy(u.c, { amount: 10_000, beneficiary: '08099999999' });
    expect(failed.body.transaction.status).toBe('failed');
    const me = await u.c.get(`${A}/gift-shop`);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ enabled: true, balance: 2, purchasesCounted: 2 });
  });

  it('only staff with giftshop.manage manage items, and items are validated', async () => {
    const support = await staff(['support']);
    expect(
      (
        await support.c.post(`${A}/admin/gift-shop/items`, {
          name: 'X',
          kind: 'physical',
          points: 1,
        })
      ).status,
    ).toBe(403);
    const noNet = await newItem({ name: 'Airtime', kind: 'airtime', points: 5 });
    expect(noNet.status).toBe(422);
    const badNet = await newItem({
      name: 'Airtime',
      kind: 'airtime',
      points: 5,
      serviceCode: 'mtn-data',
      amount: 10_000,
    });
    expect(badNet.status).toBe(422);
    // An unclaimed item can be deleted.
    const spare = await newItem({ name: 'Mug', kind: 'physical', points: 2 });
    expect(spare.status).toBe(201);
    expect((await admin.c.del(`${A}/admin/gift-shop/items/${spare.body.id}`)).status).toBe(204);
    expect(await lastAudit('gift_item.delete', spare.body.id)).toBeTruthy();
    const badPlan = await newItem({
      name: 'Data',
      kind: 'data',
      points: 5,
      serviceCode: 'mtn-data',
      variationCode: 'nope',
    });
    expect(badPlan.status).toBe(422);
  });

  it('airtime gift: claim takes the points, admin sends it through VTpass from promotions', async () => {
    const item = await newItem({
      name: '₦100 MTN airtime',
      kind: 'airtime',
      points: 3,
      serviceCode: 'mtn',
      amount: 10_000,
    });
    expect(item.status).toBe(201);
    expect(await lastAudit('gift_item.create', item.body.id)).toBeTruthy();

    const u = await shopper(2);
    const early = await u.c.post(`${A}/gift-shop/redeem`, {
      item: item.body.id,
      phone: '08011111111',
    });
    expect(early.status).toBe(422);
    expect(early.body.error.message).toMatch(/1 more point/);

    expect((await airtime(u.c)).status).toBe(201);
    const before = await balanceOf(u.id);
    const claim = await u.c.post(`${A}/gift-shop/redeem`, {
      item: item.body.id,
      phone: '+2348011111111',
    });
    expect(claim.status).toBe(201);
    expect(claim.body).toMatchObject({ status: 'pending', points: 3, phone: '08011111111' });
    expect((await u.c.get(`${A}/gift-shop`)).body.balance).toBe(0);

    const list = await claims();
    expect(list.body.items.find((r) => r.reference === claim.body.reference)).toMatchObject({
      status: 'pending',
      customer: { email: u.email },
    });

    const sent = await admin.c.post(
      `${A}/admin/gift-shop/redemptions/${claim.body.reference}/send`,
    );
    expect(sent.status).toBe(200);
    expect(sent.body.status).toBe('delivered');
    expect(sent.body.transaction).toMatch(/^TXN-/);
    expect(await lastAudit('gift.send', claim.body.reference)).toBeTruthy();
    // The wallet got the gift's value and spent it on the gift: unchanged.
    expect(await balanceOf(u.id)).toBe(before);
    const t = await db('transactions').where({ reference: sent.body.transaction }).first();
    expect(t).toMatchObject({ channel: 'gift', status: 'successful' });
    // A gift doesn't earn a point.
    expect((await u.c.get(`${A}/gift-shop`)).body.balance).toBe(0);
    const again = await admin.c.post(
      `${A}/admin/gift-shop/redemptions/${claim.body.reference}/send`,
    );
    expect(again.status).toBe(409);
    const note = await db('notifications').where({ user_id: u.id, type: 'gift.delivered' }).first();
    expect(note).toBeTruthy();
  });

  it('a gift VTpass fails leaves its value in the wallet', async () => {
    const item = await newItem({
      name: '₦100 airtime (any)',
      kind: 'airtime',
      points: 1,
      serviceCode: 'mtn',
      amount: 10_000,
    });
    const u = await shopper(1);
    const before = await balanceOf(u.id);
    const claim = await u.c.post(`${A}/gift-shop/redeem`, {
      item: item.body.id,
      phone: '08099999999',
    });
    const sent = await admin.c.post(
      `${A}/admin/gift-shop/redemptions/${claim.body.reference}/send`,
    );
    expect(sent.body.status).toBe('failed');
    expect(await balanceOf(u.id)).toBe(before + 10_000);
  });

  it('a gift the purchase rules block is not charged and stays waiting', async () => {
    const item = await newItem({
      name: '₦100 airtime (limit)',
      kind: 'airtime',
      points: 1,
      serviceCode: 'mtn',
      amount: 10_000,
    });
    const u = await shopper(1);
    const before = await balanceOf(u.id);
    const claim = await u.c.post(`${A}/gift-shop/redeem`, {
      item: item.body.id,
      phone: '08011111111',
    });
    const tiers = await getSetting(db, 'kyc.tiers');
    const { kyc_tier: tier } = await db('users').where({ id: u.id }).first('kyc_tier');
    await setSetting(db, 'kyc.tiers', { ...tiers, [tier]: { ...tiers[tier], dailyLimit: 100 } });
    try {
      const sent = await admin.c.post(
        `${A}/admin/gift-shop/redemptions/${claim.body.reference}/send`,
      );
      expect(sent.status).toBe(422);
      expect(sent.body.error.code).toBe('DAILY_LIMIT');
    } finally {
      await setSetting(db, 'kyc.tiers', tiers);
    }
    expect(await balanceOf(u.id)).toBe(before);
    const row = await db('gift_redemptions').where({ reference: claim.body.reference }).first();
    expect(row.status).toBe('pending');
  });

  it('physical gift: delivery details, stock, ship, deliver; declining returns the points', async () => {
    const item = await newItem({
      name: 'Power bank 10,000mAh',
      kind: 'physical',
      points: 1,
      stock: 1,
    });
    expect(item.status).toBe(201);
    const u = await shopper(2);
    const noAddress = await u.c.post(`${A}/gift-shop/redeem`, {
      item: item.body.id,
      phone: '08011111111',
    });
    expect(noAddress.status).toBe(422);
    expect(noAddress.body.error.details.fields).toHaveProperty('address');
    const body = {
      item: item.body.id,
      phone: '08011111111',
      recipientName: 'Ada Obi',
      address: '12 Zoo Road, Kano',
      state: 'Kano',
    };
    const first = await u.c.post(`${A}/gift-shop/redeem`, body);
    expect(first.status).toBe(201);
    const sold = await u.c.post(`${A}/gift-shop/redeem`, body);
    expect(sold.status).toBe(409); // out of stock

    const ref = first.body.reference;
    expect((await admin.c.post(`${A}/admin/gift-shop/redemptions/${ref}/send`)).status).toBe(409);
    const shipped = await admin.c.post(`${A}/admin/gift-shop/redemptions/${ref}/progress`, {
      status: 'shipped',
      note: 'GIG waybill 123',
    });
    expect(shipped.body.status).toBe('shipped');
    const delivered = await admin.c.post(`${A}/admin/gift-shop/redemptions/${ref}/progress`, {
      status: 'delivered',
    });
    expect(delivered.body.status).toBe('delivered');
    expect(
      (await admin.c.post(`${A}/admin/gift-shop/redemptions/${ref}/reject`, { note: 'Too late' }))
        .status,
    ).toBe(409);

    // Decline: points and stock come back.
    await admin.c.put(`${A}/admin/gift-shop/items/${item.body.id}`, {
      name: 'Power bank 10,000mAh',
      kind: 'physical',
      points: 1,
      stock: 1,
      isActive: true,
    });
    const second = await u.c.post(`${A}/gift-shop/redeem`, body);
    expect(second.status).toBe(201);
    expect((await u.c.get(`${A}/gift-shop`)).body.balance).toBe(0);
    expect(
      (await admin.c.post(`${A}/admin/gift-shop/redemptions/${second.body.reference}/reject`, {}))
        .status,
    ).toBe(422);
    const rejected = await admin.c.post(
      `${A}/admin/gift-shop/redemptions/${second.body.reference}/reject`,
      { note: 'Address is outside our delivery area.' },
    );
    expect(rejected.body.status).toBe('rejected');
    expect((await u.c.get(`${A}/gift-shop`)).body.balance).toBe(1);
    const items = (await admin.c.get(`${A}/admin/gift-shop/items`)).body.items;
    expect(items.find((i) => i.id === item.body.id).stock).toBe(1);
    // Claimed items can't be deleted.
    expect((await admin.c.del(`${A}/admin/gift-shop/items/${item.body.id}`)).status).toBe(409);
  });

  it('the shop can be closed in settings', async () => {
    const u = await shopper(0);
    await db('settings')
      .where({ key: 'giftShop' })
      .update({ value: JSON.stringify({ enabled: false }) });
    try {
      const me = await u.c.get(`${A}/gift-shop`);
      expect(me.body).toMatchObject({ enabled: false, items: [] });
    } finally {
      await db('settings')
        .where({ key: 'giftShop' })
        .update({ value: JSON.stringify({ enabled: true }) });
    }
  });
});
