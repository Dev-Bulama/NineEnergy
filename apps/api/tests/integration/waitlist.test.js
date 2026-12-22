import request from 'supertest';
import { describe, it, expect, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, lastAudit } = fixtures(db, app);
const tag = Date.now().toString(36);

afterAll(async () => {
  await db('waitlist').where('email', 'like', `%${tag}%`).del();
  await db.destroy();
});

describe('gas & oil coming soon', () => {
  it('visitors join with an email; joining again changes nothing', async () => {
    const join = (body) => request(app).post(`${A}/waitlist`).send(body);
    const email = `ada.${tag}@example.com`;
    expect((await join({ product: 'gas', email, phone: '0801 234 5678' })).status).toBe(201);
    expect((await join({ product: 'gas', email: email.toUpperCase() })).status).toBe(201);
    expect((await join({ product: 'oil', email })).status).toBe(201);
    const rows = await db('waitlist').where({ email });
    expect(rows.map((r) => r.product).sort()).toEqual(['gas', 'oil']);
    expect(rows.find((r) => r.product === 'gas').phone).toBe('+2348012345678');

    const missing = await join({ product: 'gas' });
    expect(missing.status).toBe(422);
    expect(missing.body.error.details.fields.email).toMatch(/email/);
    expect((await join({ product: 'water', email })).status).toBe(422);
    expect((await join({ product: 'gas', email: 'nope' })).status).toBe(422);
    // Bots filling the hidden field are dropped quietly.
    const bot = `bot.${tag}@example.com`;
    expect((await join({ product: 'gas', email: bot, website: 'x' })).status).toBe(201);
    expect(await db('waitlist').where({ email: bot }).first()).toBeUndefined();
  });

  it('signed-in customers join in one tap and see what they joined', async () => {
    const c = await customer({ balance: 0 });
    expect((await c.c.get(`${A}/waitlist/me`)).body.products).toEqual([]);
    expect((await c.c.post(`${A}/waitlist`, { product: 'oil' })).status).toBe(201);
    await c.c.post(`${A}/waitlist`, { product: 'oil' });
    expect((await c.c.get(`${A}/waitlist/me`)).body.products).toEqual(['oil']);
    expect((await request(app).get(`${A}/waitlist/me`)).status).toBe(401);
  });

  it('works while purchases are paused for maintenance', async () => {
    await db('settings').where({ key: 'maintenance.enabled' }).update({ value: 'true' });
    try {
      const res = await request(app)
        .post(`${A}/waitlist`)
        .send({ product: 'gas', email: `maint.${tag}@example.com` });
      expect(res.status).toBe(201);
    } finally {
      await db('settings').where({ key: 'maintenance.enabled' }).update({ value: 'false' });
    }
  });

  it('Operations sees the list and exports it (audited); others can’t', async () => {
    const ops = await staff(['operations']);
    const list = await ops.c.get(`${A}/admin/gas-oil/waitlist?product=gas`);
    expect(list.status).toBe(200);
    expect(list.body.counts.gas).toBeGreaterThanOrEqual(2);
    expect(list.body.items.every((w) => w.product === 'gas')).toBe(true);
    expect(list.body.items.some((w) => w.email === `ada.${tag}@example.com`)).toBe(true);

    const csv = await ops.c.get(`${A}/admin/gas-oil/waitlist.csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain(`ada.${tag}@example.com`);
    expect(JSON.parse((await lastAudit('waitlist.export')).after).product).toBe('all');

    const editor = await staff(['content_manager']);
    expect((await editor.c.get(`${A}/admin/gas-oil/waitlist`)).status).toBe(403);
  });

  it('the gas & oil switch stays off until ordering is built', async () => {
    const admin = await staff(['super_admin']);
    const on = await admin.c.put(`${A}/admin/settings/features`, {
      value: { scheduledPurchases: true, promoCodes: true, gasOil: true },
    });
    expect(on.status).toBe(422);
    expect(JSON.stringify(on.body.error)).toMatch(/coming soon/);
    expect((await request(app).get(`${A}/bootstrap`)).body.features.gasOil).toBe(false);
  });
});
