import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { previewCatalogue, confirmCatalogueImport } from '../../src/catalogue/importer.js';
import { startMockVtpass } from '../mocks/vtpass.js';
import { startMockPaystack } from '../mocks/paystack.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, buy } = fixtures(db, app);
let vt;
let ps;

beforeAll(async () => {
  vt = await startMockVtpass({ port: 4197 });
  ps = await startMockPaystack({ port: 4198, secretKey: 'sk_test_mock' });
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
});
afterAll(async () => {
  await vt.close();
  await ps.close();
  await db.destroy();
});

describe('admin dashboard', () => {
  it('reports period stats, sales by category and alerts; needs dashboard.view', async () => {
    const admin = await staff(['admin']);
    const before = (await admin.c.get(`${A}/admin/dashboard`)).body;
    expect(before.period.from).toMatch(/^\d{4}-\d{2}-01$/);

    const u = await customer();
    expect((await buy(u.c)).status).toBe(201);
    expect((await buy(u.c, { beneficiary: '08099999999' })).body.transaction.status).toBe('failed');

    const res = await admin.c.get(`${A}/admin/dashboard`);
    expect(res.status).toBe(200);
    const d = res.body;
    expect(d.stats.users.value).toBe(before.stats.users.value + 1);
    expect(d.stats.transactions.value).toBe(before.stats.transactions.value + 2);
    expect(d.stats.revenue.value).toBe(before.stats.revenue.value + 100_000);
    expect(d.stats.successRate.value).toBeGreaterThan(0);
    expect(d.stats.revenue.trend).toHaveLength(d.period.days);
    const airtime = d.sales.find((s) => s.slug === 'airtime');
    expect(airtime.current).toBeGreaterThanOrEqual(100_000);
    expect(d.distribution.reduce((s, x) => s + x.share, 0)).toBeCloseTo(100, 0);
    expect(d.recent[0]).toMatchObject({ status: 'failed', user: { id: u.publicId } });
    expect(d.alerts).toHaveProperty('kycReviews');

    // A custom range, and a bad one.
    const range = await admin.c.get(`${A}/admin/dashboard?from=2026-01-01&to=2026-01-31`);
    expect(range.body.period).toMatchObject({ days: 31, previous: { from: '2025-12-01' } });
    expect(range.body.stats.transactions.value).toBe(0);
    const bad = await admin.c.get(`${A}/admin/dashboard?from=2026-02-01&to=2026-01-01`);
    expect(bad.status).toBe(422);

    // Staff roles without dashboard.view are refused; customers too.
    expect((await u.c.get(`${A}/admin/dashboard`)).status).toBe(403);
  });

  it('shows provider balances (VTpass and Paystack)', async () => {
    const admin = await staff(['finance']);
    const res = await admin.c.get(`${A}/admin/dashboard/balances?refresh=1`);
    expect(res.status).toBe(200);
    expect(res.body.vtpass.balance).toBeGreaterThan(0);
    expect(res.body.paystack).toMatchObject({ balance: 12_345_600, error: null });
  });

  it('searches users and transactions, limited by permission', async () => {
    const u = await customer({ name: ['Zainab', 'Quadri'] });
    const t = (await buy(u.c, { beneficiary: '08011111111' })).body.transaction;
    const support = await staff(['support']);
    const byName = await support.c.get(`${A}/admin/search?q=Zainab Quadri`);
    expect(byName.body.users.map((x) => x.id)).toContain(u.publicId);
    const byRef = await support.c.get(`${A}/admin/search?q=${t.reference}`);
    expect(byRef.body.transactions[0].reference).toBe(t.reference);
    const byPhone = await support.c.get(`${A}/admin/search?q=${u.phone}`);
    expect(byPhone.body.users.map((x) => x.id)).toContain(u.publicId);

    const content = await staff(['content_manager']);
    const none = await content.c.get(`${A}/admin/search?q=Zainab`);
    expect(none.body).toEqual({ users: [], transactions: [] });
    expect((await support.c.get(`${A}/admin/search?q=a`)).status).toBe(422);
  });
});
