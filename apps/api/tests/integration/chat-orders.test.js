import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, lastAudit } = fixtures(db, app);
const ref = () => `ZT-${Math.random().toString(36).slice(2, 10)}`;
afterAll(() => db.destroy());

describe('chat-widget orders', () => {
  it('only the Super Admin creates the key; it is shown once and only its hint is kept', async () => {
    const admin = await staff(['admin']);
    expect((await admin.c.post(`${A}/admin/chat-orders/key`)).status).toBe(403);
    const sa = await staff(['super_admin']);
    const made = await sa.c.post(`${A}/admin/chat-orders/key`);
    expect(made.status).toBe(201);
    expect(made.body.key).toMatch(/^nco_/);
    expect(made.body.hint).toBe(made.body.key.slice(-4));
    expect(await lastAudit('chat_orders.key_create')).toBeTruthy();
    const status = await sa.c.get(`${A}/admin/chat-orders/key`);
    expect(status.body).toMatchObject({ configured: true, hint: made.body.hint });
    expect(JSON.stringify(status.body)).not.toContain(made.body.key);
    const stored = await db('settings').where({ key: 'chatOrders.key' }).first('value');
    expect(stored.value).not.toContain(made.body.key);
  });

  it('records orders from the provider, matches customers and updates by reference', async () => {
    const sa = await staff(['super_admin']);
    const { key } = (await sa.c.post(`${A}/admin/chat-orders/key`)).body;
    const u = await customer({ name: ['Halima', 'Bello'] });
    const send = (body, k = key) =>
      request(app).post(`${A}/integrations/chat-orders`).set('X-Api-Key', k).send(body);

    expect(
      (await send({ reference: 'x', amount: 100, service: 'airtime' }, 'nco_wrong')).status,
    ).toBe(401);
    const r1 = ref();
    const first = await send({
      reference: r1,
      status: 'pending',
      amount: 1500.5,
      service: 'airtime',
      product: 'MTN Airtime',
      beneficiary: '08031234567',
      customer: { name: 'Halima B', phone: u.phone },
    });
    expect(first.status).toBe(201);
    expect(first.body.matched).toBe(true);
    const again = await request(app)
      .post(`${A}/integrations/chat-orders`)
      .set('Authorization', `Bearer ${key}`)
      .send({ reference: r1, status: 'completed', amount: 1500.5, service: 'airtime' });
    expect(again.status).toBe(200);
    const row = await db('chat_orders').where({ external_reference: r1 }).first();
    expect({ amount: Number(row.amount), status: row.status }).toEqual({
      amount: 150050,
      status: 'successful',
    });

    const bad = await send({ reference: ref(), amount: -5, service: 'data' });
    expect(bad.status).toBe(422);

    // Someone without an account yet, matched later after they sign up.
    const r2 = ref();
    const email = `later-${Date.now()}@example.com`;
    expect(
      (await send({ reference: r2, amount: 2000, service: 'data', customer: { email } })).body,
    ).toMatchObject({ matched: false });

    const reader = await staff(['finance']);
    const list = await reader.c.get(`${A}/admin/chat-orders?user=${u.publicId}`);
    expect(list.status).toBe(200);
    expect(list.body.items[0]).toMatchObject({
      reference: r1,
      status: 'successful',
      amount: 150050,
      customer: { name: 'Halima Bello' },
    });
    const unmatched = await reader.c.get(`${A}/admin/chat-orders?matched=no&q=${r2}`);
    expect(unmatched.body.items[0].contact.email).toBe(email);

    await db('users').where({ id: u.id }).update({ email });
    // (email now taken by Halima for the test: rematch links r2 to her)
    const re = await reader.c.post(`${A}/admin/chat-orders/rematch`);
    expect(re.body.matched).toBeGreaterThanOrEqual(1);
    const linked = await db('chat_orders').where({ external_reference: r2 }).first('user_id');
    expect(Number(linked.user_id)).toBe(Number(u.id));

    // Customers and support-only staff can't read the list.
    expect((await u.c.get(`${A}/admin/chat-orders`)).status).toBe(403);
  });

  it('a revoked key stops working', async () => {
    const sa = await staff(['super_admin']);
    const { key } = (await sa.c.post(`${A}/admin/chat-orders/key`)).body;
    await sa.c.del(`${A}/admin/chat-orders/key`);
    const res = await request(app)
      .post(`${A}/integrations/chat-orders`)
      .set('X-Api-Key', key)
      .send({ reference: ref(), amount: 100, service: 'airtime' });
    expect(res.status).toBe(401);
  });
});
