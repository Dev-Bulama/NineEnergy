import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff } = fixtures(db, app);

afterAll(async () => {
  await db.destroy();
});

/** Notifications a staff member got for staff work, newest first. Delivery is async. */
async function staffNotes(userId, type) {
  for (let i = 0; i < 40; i++) {
    const rows = await db('notifications')
      .where({ user_id: userId, category: 'staff', type })
      .orderBy('id', 'desc');
    if (rows.length) return rows;
    await new Promise((r) => setTimeout(r, 25));
  }
  return [];
}

describe('staff work queue and notifications', () => {
  let support;
  let finance;
  beforeAll(async () => {
    support = await staff(['support']);
    finance = await staff(['finance']);
  });

  it('a new ticket notifies support staff (not finance) and shows on the Support badge', async () => {
    const before = (await support.c.get(`${A}/admin/work-queue`)).body;
    expect(before.byNav).toHaveProperty('/admin/support');
    const u = await customer({ balance: 0 });
    const t = await u.c.post(`${A}/support/tickets`, {
      subject: 'Data not received',
      category: 'other',
      message: 'My data bundle did not arrive on my line.',
    });
    expect(t.status).toBe(201);
    const ref = t.body.ticket.reference;

    const notes = await staffNotes(support.id, 'staff.ticket_new');
    expect(notes[0]).toMatchObject({ title: `New ticket ${ref}`, link: `/admin/support/${ref}` });
    expect(
      await db('notifications').where({ user_id: finance.id, type: 'staff.ticket_new' }),
    ).toHaveLength(0);
    // It is unread under the bell.
    const unread = await support.c.get(`${A}/notifications/unread-count`);
    expect(unread.body.unread).toBeGreaterThan(0);

    const after = (await support.c.get(`${A}/admin/work-queue`)).body;
    expect(after.counts.tickets).toBe(before.counts.tickets + 1);
    expect(after.byNav['/admin/support']).toBe(before.byNav['/admin/support'] + 1);
    // Finance can't act on tickets, so no Support count for them.
    const fin = (await finance.c.get(`${A}/admin/work-queue`)).body;
    expect(fin.byNav['/admin/support']).toBeUndefined();
    expect(fin.counts).toHaveProperty('refundRequests');

    // Once support replies, the ticket is assigned; the customer's next reply goes to that person.
    const other = await staff(['support']);
    expect(
      (await support.c.post(`${A}/admin/tickets/${ref}/reply`, { message: 'Checking now.' }))
        .status,
    ).toBe(200);
    expect(
      (
        await u.c.post(`${A}/support/tickets/${ref}/messages`, {
          message: 'Thanks, still waiting.',
        })
      ).status,
    ).toBeLessThan(300);
    expect(await staffNotes(support.id, 'staff.ticket_reply')).toHaveLength(1);
    expect(
      await db('notifications').where({ user_id: other.id, type: 'staff.ticket_reply' }),
    ).toHaveLength(0);
  });

  it('deletion requests and gift claims reach admins, with counts on Users and Gift shop', async () => {
    const admin = await staff(['admin']);
    const before = (await admin.c.get(`${A}/admin/work-queue`)).body;

    const u = await customer({ balance: 0 });
    const del = await u.c.post(`${A}/account/deletion`, { password: u.password });
    expect(del.status).toBeLessThan(300);
    const delNote = (await staffNotes(admin.id, 'staff.deletion_request'))[0];
    expect(delNote.link).toBe('/admin/users/deletions');

    // A customer with points claims a gift.
    const g = await customer({ balance: 0 });
    const [itemId] = await db('gift_items').insert({
      public_id: crypto.randomUUID(),
      name: 'Queue test mug',
      kind: 'physical',
      points: 1,
      is_active: true,
    });
    const item = await db('gift_items').where({ id: itemId }).first('public_id');
    await db('gift_points').insert({
      user_id: g.id,
      points: 1,
      reason: 'adjust',
      source_type: 'test',
      source_id: Date.now(),
    });
    const claim = await g.c.post(`${A}/gift-shop/redeem`, {
      item: item.public_id,
      phone: '08011111111',
      recipientName: 'Ada Obi',
      address: '1 Test Road',
      state: 'Lagos',
    });
    expect(claim.status).toBe(201);
    expect((await staffNotes(admin.id, 'staff.gift_claim'))[0].link).toBe('/admin/gift-shop');

    const after = (await admin.c.get(`${A}/admin/work-queue`)).body;
    expect(after.counts.deletionRequests).toBe(before.counts.deletionRequests + 1);
    expect(after.counts.giftClaims).toBe(before.counts.giftClaims + 1);
    expect(after.byNav['/admin/users']).toBe(before.byNav['/admin/users'] + 1);
    expect(after.byNav['/admin/gift-shop']).toBe(before.byNav['/admin/gift-shop'] + 1);
  });

  it('customers can’t read the work queue', async () => {
    const u = await customer({ balance: 0 });
    expect((await u.c.get(`${A}/admin/work-queue`)).status).toBe(403);
  });
});
