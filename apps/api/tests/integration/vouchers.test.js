import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { todayInLagos } from '../../src/content/careers.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, lastAudit } = fixtures(db, app);
let maker;
let checker;

beforeAll(async () => {
  maker = await staff(['admin']);
  checker = await staff(['admin']);
});
afterAll(async () => {
  await db.destroy();
});

const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const points = async (u) => (await u.c.get(`${A}/gift-shop`)).body.balance;

/** A customer who joined on a given day (Lagos time), far from other tests' users. */
async function joinedOn(day) {
  const u = await customer({ balance: 0 });
  await db('users')
    .where({ id: u.id })
    .update({ created_at: new Date(`${day}T12:00:00+01:00`) });
  return u;
}

const joined1999 = { type: 'joined', from: '1999-01-01', to: '1999-12-31' };

describe('gift vouchers', () => {
  it('a second admin approves; each customer claims their own points once', async () => {
    const first = await joinedOn('1999-01-01');
    const last = await joinedOn('1999-12-31');
    const outside = await joinedOn('2000-01-01');
    const staffMember = await staff(['support']);
    await db('users')
      .where({ id: staffMember.id })
      .update({ created_at: new Date('1999-06-01T12:00:00Z') });

    const preview = await maker.c.post(`${A}/admin/gift-vouchers/preview`, {
      audience: joined1999,
    });
    // Staff are never included; the admin sees who would get it.
    expect(preview.body).toMatchObject({ recipients: 2, matched: 2 });
    expect(preview.body.customers.map((c) => c.email)).toEqual([first.email, last.email]);

    const bad = await maker.c.post(`${A}/admin/gift-vouchers`, {
      title: 'Thank you',
      points: 0,
      audience: { type: 'joined', from: '1999-12-31', to: '1999-01-01' },
      claimBy: inDays(-1),
    });
    expect(bad.status).toBe(422);

    const made = await maker.c.post(`${A}/admin/gift-vouchers`, {
      title: 'Thank you for 1999',
      message: 'A gift for being with us.',
      points: 500,
      audience: joined1999,
      claimBy: inDays(30),
    });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      status: 'pending',
      points: 500,
      recipients: 2,
      audienceLabel: 'Customers who joined 1999-01-01 to 1999-12-31',
    });
    expect(await lastAudit('gift.voucher.create', made.body.id)).toBeTruthy();
    const id = made.body.id;

    // Nothing reaches customers before approval.
    expect((await first.c.get(`${A}/gift-shop`)).body.vouchers).toEqual([]);
    // The creator can't approve their own send; support can't approve at all.
    const self = await maker.c.post(`${A}/admin/gift-vouchers/${id}/approve`);
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe('SAME_STAFF');
    expect((await staffMember.c.post(`${A}/admin/gift-vouchers/${id}/approve`)).status).toBe(403);

    // Someone who joins the audience after creation but before approval is included.
    const late = await joinedOn('1999-06-15');
    const ok = await checker.c.post(`${A}/admin/gift-vouchers/${id}/approve`);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ status: 'approved', recipients: 3 });
    expect(await lastAudit('gift.voucher.approve', id)).toBeTruthy();
    expect((await checker.c.post(`${A}/admin/gift-vouchers/${id}/approve`)).status).toBe(409);

    const shop = (await first.c.get(`${A}/gift-shop`)).body;
    expect(shop.vouchers).toEqual([
      expect.objectContaining({ id, title: 'Thank you for 1999', points: 500 }),
    ]);
    expect((await outside.c.get(`${A}/gift-shop`)).body.vouchers).toEqual([]);
    // Each recipient is told (sent in the background).
    await expect
      .poll(() =>
        db('notifications')
          .whereIn('user_id', [first.id, last.id, late.id])
          .where({ type: 'gift.voucher' })
          .count({ n: '*' })
          .then(([r]) => Number(r.n)),
      )
      .toBe(3);

    const before = await points(first);
    const claim = await first.c.post(`${A}/gift-shop/vouchers/${id}/claim`);
    expect(claim.status).toBe(200);
    expect(claim.body.points).toBe(500);
    expect(claim.body.shop.vouchers).toEqual([]);
    expect(await points(first)).toBe(before + 500);
    expect((await first.c.post(`${A}/gift-shop/vouchers/${id}/claim`)).status).toBe(409);
    expect(await points(first)).toBe(before + 500);
    // Not a recipient: can't claim it.
    expect((await outside.c.post(`${A}/gift-shop/vouchers/${id}/claim`)).status).toBe(404);
    // Wallets are untouched: points are only for the gift shop.
    expect(Number((await db('wallets').where({ user_id: first.id }).first()).balance)).toBe(0);

    const list = (await checker.c.get(`${A}/admin/gift-vouchers`)).body.items;
    expect(list.find((v) => v.id === id)).toMatchObject({ recipients: 3, claimed: 1 });

    // Who it went to and what each did. Using points in the shop after claiming counts as used.
    await db('gift_redemptions').insert({
      reference: `GFT-V-${Date.now()}`,
      user_id: first.id,
      gift_item_id: (
        await db('gift_items').insert({
          public_id: crypto.randomUUID(),
          name: 'Test gift',
          kind: 'physical',
          points: 100,
        })
      )[0],
      item_name: 'Test gift',
      kind: 'physical',
      points: 100,
      phone: '+2348030000000',
      created_at: new Date(Date.now() + 1000),
    });
    const report = (await maker.c.get(`${A}/admin/gift-vouchers/${id}/recipients`)).body;
    expect(report.summary).toEqual({ sent: 3, received: 3, claimed: 1, used: 1, expired: 0 });
    const byEmail = Object.fromEntries(report.items.map((i) => [i.email, i.status]));
    expect(byEmail).toEqual({
      [first.email]: 'used',
      [last.email]: 'received',
      [late.email]: 'received',
    });
    const used = await maker.c.get(`${A}/admin/gift-vouchers/${id}/recipients?status=used`);
    expect(used.body.items.map((i) => i.email)).toEqual([first.email]);
    const waiting = await maker.c.get(`${A}/admin/gift-vouchers/${id}/recipients?status=waiting`);
    expect(waiting.body.total).toBe(2);
  });

  it('the admin can untick customers in the list to leave them out', async () => {
    const keep = await joinedOn('1998-03-01');
    const skip = await joinedOn('1998-04-01');
    const skipId = (await db('users').where({ id: skip.id }).first('public_id')).public_id;
    const audience = { type: 'joined', from: '1998-01-01', to: '1998-12-31', exclude: [skipId] };
    const preview = await maker.c.post(`${A}/admin/gift-vouchers/preview`, { audience });
    expect(preview.body).toMatchObject({ recipients: 1, matched: 2 });
    const made = await maker.c.post(`${A}/admin/gift-vouchers`, {
      title: 'Picked customers',
      points: 50,
      audience,
      claimBy: inDays(10),
    });
    expect(made.body).toMatchObject({
      recipients: 1,
      audienceLabel: 'Customers who joined 1998-01-01 to 1998-12-31, 1 left out',
    });
    await checker.c.post(`${A}/admin/gift-vouchers/${made.body.id}/approve`);
    expect((await keep.c.get(`${A}/gift-shop`)).body.vouchers).toHaveLength(1);
    expect((await skip.c.get(`${A}/gift-shop`)).body.vouchers).toEqual([]);
  });

  it('past the claim-by date the voucher disappears and can no longer be claimed', async () => {
    const u = await joinedOn('1998-03-03');
    const made = await maker.c.post(`${A}/admin/gift-vouchers`, {
      title: 'Short one',
      points: 10,
      audience: { type: 'joined', from: '1998-01-01', to: '1998-12-31' },
      claimBy: todayInLagos(),
    });
    expect(made.status).toBe(201);
    await checker.c.post(`${A}/admin/gift-vouchers/${made.body.id}/approve`);
    expect((await u.c.get(`${A}/gift-shop`)).body.vouchers).toHaveLength(1);
    await db('gift_vouchers')
      .where({ public_id: made.body.id })
      .update({ claim_by: inDays(-1) });
    expect((await u.c.get(`${A}/gift-shop`)).body.vouchers).toEqual([]);
    const late = await u.c.post(`${A}/gift-shop/vouchers/${made.body.id}/claim`);
    expect(late.status).toBe(410);
  });

  it('a pasted list of emails and phones; rejected or withdrawn sends reach nobody', async () => {
    const a = await customer({ balance: 0 });
    const b = await customer({ balance: 0 });
    const contacts = `${a.email}\n0${b.phone.slice(1)}, nobody@example.com, 123`;
    const preview = await maker.c.post(`${A}/admin/gift-vouchers/preview`, {
      audience: { type: 'list', contacts },
    });
    expect(preview.body.recipients).toBe(2);
    expect(preview.body.unmatched).toEqual(['nobody@example.com', '123']);

    const made = await maker.c.post(`${A}/admin/gift-vouchers`, {
      title: 'Picked customers',
      points: 50,
      audience: { type: 'list', contacts },
      claimBy: inDays(7),
    });
    expect(made.body).toMatchObject({ recipients: 2, audience: { type: 'list' } });
    expect(made.body.audience).not.toHaveProperty('contacts'); // never echoed back

    expect(
      (await checker.c.post(`${A}/admin/gift-vouchers/${made.body.id}/reject`, {})).status,
    ).toBe(422);
    const no = await checker.c.post(`${A}/admin/gift-vouchers/${made.body.id}/reject`, {
      note: 'Wrong list',
    });
    expect(no.body).toMatchObject({ status: 'rejected', note: 'Wrong list' });
    expect((await checker.c.post(`${A}/admin/gift-vouchers/${made.body.id}/approve`)).status).toBe(
      409,
    );
    expect((await a.c.get(`${A}/gift-shop`)).body.vouchers).toEqual([]);

    const again = await maker.c.post(`${A}/admin/gift-vouchers`, {
      title: 'Picked customers',
      points: 50,
      audience: { type: 'list', contacts: a.email },
      claimBy: inDays(7),
    });
    const withdrawn = await maker.c.post(`${A}/admin/gift-vouchers/${again.body.id}/reject`, {
      note: 'Typo in the title',
    });
    expect(withdrawn.body.status).toBe('cancelled');

    const none = await maker.c.post(`${A}/admin/gift-vouchers`, {
      title: 'Nobody',
      points: 5,
      audience: { type: 'list', contacts: 'nobody@example.com' },
      claimBy: inDays(7),
    });
    expect(none.status).toBe(422);
    expect(none.body.error.code).toBe('NO_RECIPIENTS');
  });

  it('only staff with the voucher permissions see or send vouchers', async () => {
    const support = await staff(['support']);
    expect((await support.c.get(`${A}/admin/gift-vouchers`)).status).toBe(403);
    const cust = await customer({ balance: 0 });
    expect((await cust.c.get(`${A}/admin/gift-vouchers`)).status).toBe(403);
  });
});
