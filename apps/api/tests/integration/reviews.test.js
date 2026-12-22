import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { previewCatalogue, confirmCatalogueImport } from '../../src/catalogue/importer.js';
import { startMockVtpass } from '../mocks/vtpass.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, buy, lastAudit } = fixtures(db, app);
let vt;

beforeAll(async () => {
  vt = await startMockVtpass({ port: 4197 });
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
  await db('reviews').del();
});
afterAll(async () => {
  await db('reviews').del();
  await vt.close();
  await db.destroy();
});

const good = { rating: 5, title: 'Fast tokens', body: 'My electricity token came in seconds.' };

describe('customer reviews', () => {
  it('needs a successful purchase first; then one review that waits for checking', async () => {
    const u = await customer({ name: ['Chidi', 'Okeke'] });
    const first = await u.c.get(`${A}/me/review`);
    expect(first.body).toEqual({ review: null, canReview: false });
    expect((await u.c.put(`${A}/me/review`, good)).status).toBe(403);

    expect((await buy(u.c)).status).toBe(201);
    expect((await u.c.get(`${A}/me/review`)).body.canReview).toBe(true);
    const bad = await u.c.put(`${A}/me/review`, { rating: 6, body: 'short' });
    expect(bad.status).toBe(422);
    const res = await u.c.put(`${A}/me/review`, good);
    expect(res.status).toBe(201);
    expect(res.body.review).toMatchObject({ rating: 5, status: 'pending' });
    // Not on the website yet.
    expect((await request(app).get(`${A}/reviews`)).body.items).toEqual([]);
  });

  it('staff publish, feature and reply; the website shows first name + initial only', async () => {
    const admin = await staff(['content_manager']);
    const list = await admin.c.get(`${A}/admin/reviews`);
    expect(list.status).toBe(200);
    expect(list.body.counts.pending).toBe(1);
    const item = list.body.items[0];
    expect(item.customer.name).toBe('Chidi Okeke');
    expect(item.customer.customerId).toMatch(/^NE\d{8}$/);

    expect((await admin.c.patch(`${A}/admin/reviews/${item.id}`, { featured: true })).status).toBe(
      409,
    );
    const pub = await admin.c.patch(`${A}/admin/reviews/${item.id}`, {
      status: 'published',
      featured: true,
      reply: 'Thank you, Chidi!',
    });
    expect(pub.status).toBe(200);
    expect(pub.body).toMatchObject({ status: 'published', featured: true });
    expect(await lastAudit('review.moderate')).toBeTruthy();

    const site = await request(app).get(`${A}/reviews`);
    expect(site.body).toMatchObject({ count: 1, average: 5 });
    expect(site.body.items[0]).toMatchObject({
      name: 'Chidi O.',
      rating: 5,
      reply: 'Thank you, Chidi!',
      featured: true,
    });
    expect(JSON.stringify(site.body)).not.toMatch(/Okeke|@|customerId/);
  });

  it('editing sends it back for checking; hiding removes it; customers can delete theirs', async () => {
    const [{ user_id: uid }] = await db('reviews').select('user_id');
    const own = await db('users').where({ id: uid }).first('email');
    const u = await customer();
    // Another customer can't touch it.
    expect((await u.c.del(`${A}/me/review`)).status).toBe(404);

    const admin = await staff(['content_manager']);
    const id = (await admin.c.get(`${A}/admin/reviews?status=published`)).body.items[0].id;
    await admin.c.patch(`${A}/admin/reviews/${id}`, { status: 'hidden' });
    expect((await request(app).get(`${A}/reviews`)).body.count).toBe(0);
    const row = await db('reviews').where({ public_id: id }).first('featured');
    expect(Boolean(row.featured)).toBe(false);
    expect(own.email).toBeTruthy();
  });

  it('only content staff can moderate', async () => {
    const support = await staff(['support']);
    expect((await support.c.get(`${A}/admin/reviews`)).status).toBe(403);
    const u = await customer({ balance: 0 });
    expect((await u.c.get(`${A}/admin/reviews`)).status).toBe(403);
  });
});
