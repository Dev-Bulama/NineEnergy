import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { previewCatalogue, confirmCatalogueImport } from '../../src/catalogue/importer.js';
import { startMockVtpass } from '../mocks/vtpass.js';
import { startMockPaystack } from '../mocks/paystack.js';
import { fixtures, A } from './helpers/fixtures.js';
import { browser } from './helpers/client.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, buy, fund, lastAudit } = fixtures(db, app);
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

describe('admin users', () => {
  it('lists, filters, exports and shows a profile; support reads but cannot write', async () => {
    const u = await customer({ name: ['Halima', 'Okafor'] });
    await buy(u.c);
    const support = await staff(['support']);
    const list = await support.c.get(`${A}/admin/users?q=Halima Okafor`);
    expect(list.status).toBe(200);
    expect(list.body.items[0]).toMatchObject({
      id: u.publicId,
      status: 'active',
      kycTier: 1,
      orders: 1,
      balance: 1_900_000,
      isStaff: false,
    });
    const staffOnly = await support.c.get(`${A}/admin/users?role=staff&pageSize=100`);
    expect(staffOnly.body.items.every((x) => x.isStaff)).toBe(true);
    expect(staffOnly.body.items.map((x) => x.id)).toContain(support.publicId);

    const detail = (await support.c.get(`${A}/admin/users/${u.publicId}`)).body.user;
    expect(detail).toMatchObject({ name: 'Halima Okafor', hasPin: true, isStaff: false });
    expect(detail.stats).toMatchObject({ orders: 1, successful: 1, spent: 100_000 });
    expect(JSON.stringify(detail)).not.toMatch(/password|secret|hash/i);
    const txns = await support.c.get(`${A}/admin/users/${u.publicId}/transactions`);
    expect(txns.body.items).toHaveLength(1);
    expect(txns.body.items[0].secrets).toBeNull();

    const csv = await support.c.get(`${A}/admin/users/export.csv?q=Halima`);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('Halima Okafor');
    expect(await lastAudit('users.export')).toMatchObject({ actor_id: String(support.id) });

    const r = await support.c.post(`${A}/admin/users/${u.publicId}/status`, {
      status: 'suspended',
      reason: 'Chargeback',
    });
    expect(r.status).toBe(403);
  });

  it('suspends (signing the user out), bans and reactivates, with reasons and audit', async () => {
    const u = await customer();
    const admin = await staff(['admin']);
    const noReason = await admin.c.post(`${A}/admin/users/${u.publicId}/status`, {
      status: 'suspended',
    });
    expect(noReason.status).toBe(422);

    const s = await admin.c.post(`${A}/admin/users/${u.publicId}/status`, {
      status: 'suspended',
      reason: 'Suspected fraud',
    });
    expect(s.body).toEqual({ status: 'suspended' });
    expect((await u.c.get(`${A}/dashboard`)).status).toBe(401);
    const login = await browser(app).post(`${A}/auth/login`, {
      identifier: u.email,
      password: u.password,
    });
    expect(login.body.error.code).toBe('ACCOUNT_SUSPENDED');
    const a = await lastAudit('users.suspend', u.publicId);
    expect(JSON.parse(a.after)).toMatchObject({ status: 'suspended', reason: 'Suspected fraud' });
    expect(a.actor_id).toBe(String(admin.id));

    await admin.c.post(`${A}/admin/users/${u.publicId}/status`, {
      status: 'banned',
      reason: 'Confirmed fraud',
    });
    const banned = await browser(app).post(`${A}/auth/login`, {
      identifier: u.email,
      password: u.password,
    });
    expect(banned.body.error.code).toBe('ACCOUNT_BANNED');
    expect((await admin.c.get(`${A}/admin/users?status=banned`)).body.items[0].id).toBe(u.publicId);

    await admin.c.post(`${A}/admin/users/${u.publicId}/status`, { status: 'active' });
    const ok = await browser(app).post(`${A}/auth/login`, {
      identifier: u.email,
      password: u.password,
    });
    expect(ok.status).toBe(200);
    expect(await lastAudit('users.reactivate', u.publicId)).toBeTruthy();
  });

  it('guards self-actions and staff accounts', async () => {
    const admin = await staff(['admin']);
    const other = await staff(['support']);
    const self = await admin.c.post(`${A}/admin/users/${admin.publicId}/status`, {
      status: 'suspended',
      reason: 'test',
    });
    expect(self.body.error.code).toBe('SELF_ACTION');
    const onStaff = await admin.c.post(`${A}/admin/users/${other.publicId}/reset-pin`, {
      reason: 'Asked by phone',
    });
    expect(onStaff.body.error.code).toBe('STAFF_ACCOUNT');
    const sup = await staff(['super_admin']);
    const ok = await sup.c.post(`${A}/admin/users/${other.publicId}/reset-2fa`, {
      reason: 'Lost phone',
    });
    expect(ok.status).toBe(200);
    expect((await db('users').where({ id: other.id }).first()).two_factor_method).toBe('none');
  });

  it('unlocks, resets PIN and 2FA, changes tiers — each audited', async () => {
    const u = await customer();
    const admin = await staff(['admin']);
    await db('users')
      .where({ id: u.id })
      .update({ locked_until: new Date(Date.now() + 3_600_000), failed_login_count: 5 });
    await db('transaction_pins')
      .where({ user_id: u.id })
      .update({ locked_until: new Date(Date.now() + 3_600_000), failed_attempts: 5 });
    let d = (await admin.c.get(`${A}/admin/users/${u.publicId}`)).body.user;
    expect(d).toMatchObject({ loginLocked: true, pinLocked: true });
    await admin.c.post(`${A}/admin/users/${u.publicId}/unlock`);
    d = (await admin.c.get(`${A}/admin/users/${u.publicId}`)).body.user;
    expect(d).toMatchObject({ loginLocked: false, pinLocked: false });
    expect(await lastAudit('users.unlock', u.publicId)).toBeTruthy();

    const pin = await admin.c.post(`${A}/admin/users/${u.publicId}/reset-pin`, {
      reason: 'Forgot PIN, verified by phone',
    });
    expect(pin.status).toBe(200);
    expect(await db('transaction_pins').where({ user_id: u.id }).first()).toBeUndefined();
    expect(
      (await admin.c.post(`${A}/admin/users/${u.publicId}/reset-pin`, { reason: 'again' })).status,
    ).toBe(409);

    const no2fa = await admin.c.post(`${A}/admin/users/${u.publicId}/reset-2fa`, {
      reason: 'Lost phone',
    });
    expect(no2fa.body.error.code).toBe('NO_CHANGE');

    const tier = await admin.c.patch(`${A}/admin/users/${u.publicId}`, { tier: 'agent' });
    expect(tier.body.changed).toEqual(['tier']);
    const kycNoReason = await admin.c.patch(`${A}/admin/users/${u.publicId}`, { kycTier: 2 });
    expect(kycNoReason.status).toBe(422);
    const kyc = await admin.c.patch(`${A}/admin/users/${u.publicId}`, {
      kycTier: 2,
      reason: 'Verified in branch',
    });
    expect(kyc.body.changed).toEqual(['kycTier']);
    const a = await lastAudit('users.update', u.publicId);
    expect(JSON.parse(a.before)).toEqual({ kycTier: 1 });
    expect(JSON.parse(a.after)).toMatchObject({ kycTier: 2, reason: 'Verified in branch' });

    const fin = await staff(['finance']);
    expect((await fin.c.patch(`${A}/admin/users/${u.publicId}`, { tier: 'reseller' })).status).toBe(
      403,
    );
  });

  it('view-as returns a read-only snapshot without secrets and is audited', async () => {
    const u = await customer();
    await buy(u.c, {
      service: 'ikeja-electric',
      beneficiary: '1111111111111',
      variation: 'prepaid',
      amount: 200_000,
    });
    const admin = await staff(['admin']);
    const v = await admin.c.get(`${A}/admin/users/${u.publicId}/view-as`);
    expect(v.status).toBe(200);
    expect(v.body.balance).toBeGreaterThan(0);
    expect(v.body.recent.length).toBeGreaterThan(0);
    for (const t of v.body.recent) expect(t.secrets).toBeNull();
    expect(await lastAudit('users.view_as', u.publicId)).toMatchObject({
      actor_id: String(admin.id),
    });
    const support = await staff(['support']);
    expect((await support.c.get(`${A}/admin/users/${u.publicId}/view-as`)).status).toBe(403);
  });

  it('reviews KYC submissions (maker-checker, reason on reject)', async () => {
    const u = await customer();
    const [id] = await db('kyc_submissions').insert({
      user_id: u.id,
      tier: 3,
      id_type: 'passport',
      status: 'pending',
      address: '1 Allen Avenue',
      city: 'Ikeja',
      state: 'Lagos',
      documents: JSON.stringify([]),
    });
    const support = await staff(['support']);
    const q = await support.c.get(`${A}/admin/kyc`);
    expect(q.body.items.map((x) => x.id)).toContain(Number(id));
    const bad = await support.c.post(`${A}/admin/kyc/${id}/decision`, { approve: false });
    expect(bad.status).toBe(422);
    const ok = await support.c.post(`${A}/admin/kyc/${id}/decision`, { approve: true });
    expect(ok.body).toEqual({ status: 'verified' });
    expect((await db('users').where({ id: u.id }).first()).kyc_tier).toBe(3);
    expect(await lastAudit('kyc.approve', id)).toMatchObject({ actor_id: String(support.id) });
    const again = await support.c.post(`${A}/admin/kyc/${id}/decision`, { approve: true });
    expect(again.status).toBe(409);

    const fin = await staff(['finance']);
    expect((await fin.c.get(`${A}/admin/kyc`)).status).toBe(403);
  });

  it('completes deletion only with an empty wallet; anonymises but keeps orders', async () => {
    const u = await customer({ balance: 500_000 });
    await buy(u.c);
    const req = await u.c.post(`${A}/account/deletion`, { password: u.password, reason: 'Moving' });
    expect(req.status).toBe(201);
    const admin = await staff(['admin']);
    const list = await admin.c.get(`${A}/admin/deletion-requests`);
    const item = list.body.items.find((x) => x.user.id === u.publicId);
    expect(item).toMatchObject({ status: 'pending', walletBalance: 400_000 });

    const blocked = await admin.c.post(`${A}/admin/deletion-requests/${item.id}/complete`);
    expect(blocked.body.error.code).toBe('WALLET_NOT_EMPTY');

    await fund(u.id, -400_000);
    const done = await admin.c.post(`${A}/admin/deletion-requests/${item.id}/complete`);
    expect(done.body).toEqual({ status: 'completed' });
    const row = await db('users').where({ id: u.id }).first();
    expect(row).toMatchObject({ status: 'deleted', first_name: 'Deleted' });
    expect(row.email).not.toBe(u.email);
    expect(await db('transactions').where({ user_id: u.id }).count({ n: '*' })).toEqual([
      { n: '1' },
    ]);
    expect(await lastAudit('users.deletion_complete', u.publicId)).toBeTruthy();
    const login = await browser(app).post(`${A}/auth/login`, {
      identifier: u.email,
      password: u.password,
    });
    expect(login.status).toBe(401);

    // Rejection needs a reason and clears the request flag.
    const v = await customer({ balance: 0 });
    await v.c.post(`${A}/account/deletion`, { password: v.password });
    const id2 = (await admin.c.get(`${A}/admin/deletion-requests`)).body.items.find(
      (x) => x.user.id === v.publicId,
    ).id;
    expect((await admin.c.post(`${A}/admin/deletion-requests/${id2}/reject`, {})).status).toBe(422);
    const rej = await admin.c.post(`${A}/admin/deletion-requests/${id2}/reject`, {
      reason: 'Open dispute on a transaction',
    });
    expect(rej.body).toEqual({ status: 'rejected' });
    expect((await db('users').where({ id: v.id }).first()).deletion_requested_at).toBeNull();
  });

  it('restricts KYC documents to kyc.review staff', async () => {
    const { canReadUpload } = await import('../../src/support/tickets.js');
    const up = { owner_id: 999999, purpose: 'kyc', public_id: 'x' };
    const me = { id: 1 };
    expect(await canReadUpload(db, me, up, { isStaff: true, permissions: ['users.read'] })).toBe(
      false,
    );
    expect(await canReadUpload(db, me, up, { isStaff: true, permissions: ['kyc.review'] })).toBe(
      true,
    );
    const tk = { ...up, purpose: 'ticket' };
    expect(await canReadUpload(db, me, tk, { isStaff: true, permissions: ['kyc.review'] })).toBe(
      false,
    );
    expect(
      await canReadUpload(db, me, tk, { isStaff: true, permissions: ['support.manage'] }),
    ).toBe(true);
  });
});
