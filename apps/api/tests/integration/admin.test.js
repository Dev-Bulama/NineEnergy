import crypto from 'node:crypto';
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
    expect(d.alerts).not.toHaveProperty('kycReviews');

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
    // Customer money held in wallets comes from our own database, VTpass or not.
    const [w] = await db('wallets').select(
      db.raw('COALESCE(SUM(balance), 0) as total'),
      db.raw('COUNT(*) as n'),
    );
    expect(res.body.wallets).toMatchObject({ total: Number(w.total), count: Number(w.n) });
    expect(res.body.wallets.funded).toBeGreaterThan(0);
  });

  it('downloads every Wallets tab as CSV or Excel, with its filters', async () => {
    const fin = await staff(['finance']);
    const u = await customer({ balance: 0, name: ['Exporty', 'Walletson'] });
    const wallet = await db('wallets').where({ user_id: u.id }).first('id');
    const ref = `NE-EXP-${crypto.randomUUID().slice(0, 18)}`;
    await db('wallet_fundings').insert({
      reference: ref,
      user_id: u.id,
      wallet_id: wallet.id,
      amount: 123_400,
      fee: 5_000,
      gross: 128_400,
      status: 'successful',
      paid_at: new Date(),
    });
    for (const tab of [
      'overview',
      'fundings',
      'adjustments',
      'withdrawals',
      'ledger',
      'reconciliation',
    ]) {
      const csv = await fin.c.get(`${A}/admin/wallet/export/${tab}`);
      expect(csv.status, tab).toBe(200);
      expect(csv.headers['content-type']).toMatch(/text\/csv/);
      expect(csv.headers['content-disposition']).toContain(`wallets-${tab}-`);
      const xlsx = await fin.c.get(`${A}/admin/wallet/export/${tab}?format=xlsx`);
      expect(xlsx.status, tab).toBe(200);
      expect(xlsx.headers['content-type']).toMatch(/spreadsheetml/);
    }
    // Filters apply, and amounts are naira so a spreadsheet can add them up.
    const mine = await fin.c.get(`${A}/admin/wallet/export/fundings?q=${ref}`);
    const lines = mine.text.trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Amount (NGN),Fee (NGN),Paid (NGN)');
    expect(lines[1]).toContain(`${ref},Exporty Walletson`);
    expect(lines[1]).toContain(',1234,50,1284,successful,');
    const none = await fin.c.get(`${A}/admin/wallet/export/fundings?q=${ref}&status=failed`);
    expect(none.text.trim().split('\r\n')).toHaveLength(1);
    const wallets = await fin.c.get(`${A}/admin/wallet/export/overview`);
    expect(wallets.text).toContain('Customer ID,Name,Email,Phone,Balance (NGN)');

    expect(await lastAudit('wallet.export')).toMatchObject({ actor_id: String(fin.id) });
    expect((await fin.c.get(`${A}/admin/wallet/export/nope`)).status).toBe(422);
    expect(
      (await fin.c.get(`${A}/admin/wallet/export/ledger?from=2026-02-01&to=2026-01-01`)).status,
    ).toBe(422);
    const content = await staff(['content_manager']);
    expect((await content.c.get(`${A}/admin/wallet/export/overview`)).status).toBe(403);
  });

  it('adds up funding fees earned: today, this month and all time', async () => {
    const admin = await staff(['finance']);
    const before = (await admin.c.get(`${A}/admin/wallet/overview`)).body.fees;
    const u = await customer({ balance: 0 });
    const wallet = await db('wallets').where({ user_id: u.id }).first('id');
    const row = (fee, paidAt, status = 'successful') => ({
      reference: `NE-FEE-${crypto.randomUUID().slice(0, 18)}`,
      user_id: u.id,
      wallet_id: wallet.id,
      amount: 100_000,
      fee,
      gross: 100_000 + fee,
      status,
      paid_at: paidAt,
    });
    await db('wallet_fundings').insert([
      row(5_000, new Date()), // ₦50 today
      row(2_500, new Date('2020-01-15T12:00:00Z')), // ₦25 long ago
      row(9_900, new Date(), 'failed'), // never paid: not earned
    ]);
    const after = (await admin.c.get(`${A}/admin/wallet/overview`)).body.fees;
    expect(after.today - before.today).toBe(5_000);
    expect(after.month - before.month).toBe(5_000);
    expect(after.total - before.total).toBe(7_500);
    expect(after.payments - before.payments).toBe(2);
    const dash = (await admin.c.get(`${A}/admin/dashboard/balances`)).body.fees;
    expect(dash).toEqual(after);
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
  it('every account has a customer ID the user sees and support can search by', async () => {
    const u = await customer();
    const me = await u.c.get(`${A}/auth/me`);
    expect(me.body.user.customerId).toMatch(/^NE\d{8}$/);
    const other = await customer();
    expect((await other.c.get(`${A}/auth/me`)).body.user.customerId).not.toBe(
      me.body.user.customerId,
    );
    const support = await staff(['support']);
    const cid = me.body.user.customerId;
    const list = await support.c.get(`${A}/admin/users?q=${cid.toLowerCase()}`);
    expect(list.body.items.map((x) => x.id)).toEqual([u.publicId]);
    expect(list.body.items[0].customerId).toBe(cid);
    expect((await support.c.get(`${A}/admin/users/${u.publicId}`)).body.user.customerId).toBe(cid);
    const search = await support.c.get(`${A}/admin/search?q=${cid}`);
    expect(search.body.users.map((x) => x.id)).toContain(u.publicId);
  });

  it('lists, filters, exports and shows a profile; support reads but cannot write', async () => {
    const u = await customer({ name: ['Halima', 'Okafor'] });
    await buy(u.c);
    const support = await staff(['support']);
    const list = await support.c.get(`${A}/admin/users?q=Halima Okafor`);
    expect(list.status).toBe(200);
    expect(list.body.items[0]).toMatchObject({
      id: u.publicId,
      status: 'active',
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
    const a = await lastAudit('users.update', u.publicId);
    expect(JSON.parse(a.before)).toEqual({ tier: 'customer' });
    expect(JSON.parse(a.after)).toMatchObject({ tier: 'agent' });
    // There are no verification tiers to change any more.
    const kyc = await admin.c.patch(`${A}/admin/users/${u.publicId}`, { kycTier: 2 });
    expect(kyc.status).toBe(422);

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

  it('KYC review is gone', async () => {
    const admin = await staff(['admin']);
    expect((await admin.c.get(`${A}/admin/kyc`)).status).toBe(404);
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

describe('admin transactions', () => {
  it('lists with filters and totals, exports CSV and Excel (audited)', async () => {
    const u = await customer({ name: ['Ngozi', 'Ibekwe'] });
    const ok = (await buy(u.c)).body.transaction;
    const failed = (await buy(u.c, { beneficiary: '08099999999' })).body.transaction;
    const support = await staff(['support']);
    const mine = await support.c.get(`${A}/admin/transactions?user=${u.publicId}`);
    expect(mine.status).toBe(200);
    expect(mine.body.items.map((t) => t.reference)).toEqual([failed.reference, ok.reference]);
    expect(mine.body.summary).toMatchObject({
      count: 2,
      successful: 1,
      failed: 1,
      revenue: 100_000,
    });
    expect(mine.body.items[0].user).toMatchObject({ id: u.publicId, name: 'Ngozi Ibekwe' });

    const byRef = await support.c.get(`${A}/admin/transactions?q=${ok.reference}`);
    expect(byRef.body.items).toHaveLength(1);
    const failedOnly = await support.c.get(
      `${A}/admin/transactions?user=${u.publicId}&status=failed`,
    );
    expect(failedOnly.body.items.map((t) => t.status)).toEqual(['failed']);
    expect(
      (await support.c.get(`${A}/admin/transactions?from=2026-02-01&to=2026-01-01`)).status,
    ).toBe(422);

    const csv = await support.c.get(`${A}/admin/transactions/export?user=${u.publicId}`);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain(ok.reference);
    const xlsx = await support.c.get(
      `${A}/admin/transactions/export?format=xlsx&user=${u.publicId}`,
    );
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers['content-type']).toMatch(/spreadsheetml/);
    expect(Number(xlsx.headers['content-length'])).toBeGreaterThan(500);
    expect(await lastAudit('transactions.export')).toMatchObject({ actor_id: String(support.id) });
  });

  it('shows the provider exchange; token reveal needs transactions.manage and is audited', async () => {
    const u = await customer();
    const t = (
      await buy(u.c, {
        service: 'ikeja-electric',
        beneficiary: '1111111111111',
        variation: 'prepaid',
        amount: 200_000,
      })
    ).body.transaction;
    const support = await staff(['support']);
    const d = (await support.c.get(`${A}/admin/transactions/${t.reference}`)).body.transaction;
    expect(d.provider.request).toMatchObject({
      serviceID: 'ikeja-electric',
      billersCode: '1111111111111',
      variation_code: 'prepaid',
      amount: 2000,
    });
    expect(d.provider.response).toBeTruthy();
    expect(JSON.stringify(d)).not.toMatch(/secrets_enc/);
    expect(d.hasSecrets).toBe(true);
    expect(d.events.length).toBeGreaterThan(0);
    expect((await support.c.post(`${A}/admin/transactions/${t.reference}/reveal`)).status).toBe(
      403,
    );
    const fin = await staff(['finance']);
    const rev = await fin.c.post(`${A}/admin/transactions/${t.reference}/reveal`);
    expect(rev.status).toBe(200);
    expect(rev.body.secrets).toBeTruthy();
    expect(await lastAudit('transactions.reveal_token', t.reference)).toMatchObject({
      actor_id: String(fin.id),
    });
  });

  it('requeries, resolves and requests a refund that a second person approves', async () => {
    const u = await customer();
    const t = (
      await buy(u.c, {
        service: 'eko-electric',
        variation: 'prepaid',
        beneficiary: '201000000000',
        amount: 100_000,
      })
    ).body.transaction;
    expect(['pending', 'processing']).toContain(t.status);
    const fin = await staff(['finance']);
    const rq = await fin.c.post(`${A}/admin/transactions/${t.reference}/requery`);
    expect(rq.status).toBe(200);
    expect(await lastAudit('transactions.requery', t.reference)).toBeTruthy();

    expect((await fin.c.post(`${A}/admin/transactions/${t.reference}/resolve`, {})).status).toBe(
      422,
    );
    const res = await fin.c.post(`${A}/admin/transactions/${t.reference}/resolve`, {
      note: 'Customer confirmed the airtime arrived',
    });
    expect(res.status).toBe(200);
    const d = (await fin.c.get(`${A}/admin/transactions/${t.reference}`)).body.transaction;
    expect(d.resolution).toMatchObject({ note: 'Customer confirmed the airtime arrived' });

    const balance = (await db('wallets').where({ user_id: u.id }).first()).balance;
    const rf = await fin.c.post(`${A}/admin/transactions/${t.reference}/refund`, {
      note: 'Never delivered',
    });
    expect(rf.status).toBe(201);
    const dup = await fin.c.post(`${A}/admin/transactions/${t.reference}/refund`, {
      note: 'Again',
    });
    expect(dup.body.error.code).toBe('REFUND_PENDING');
    // The maker can't approve their own request; another approver can.
    const id = rf.body.refundRequest.id;
    const self = await fin.c.post(`${A}/admin/vtpass/refund-requests/${id}/approve`);
    expect(self.status).toBe(403);
    const sup = await staff(['super_admin']);
    expect((await sup.c.post(`${A}/admin/vtpass/refund-requests/${id}/approve`)).status).toBe(200);
    const after = (await db('wallets').where({ user_id: u.id }).first()).balance;
    expect(Number(after) - Number(balance)).toBe(t.total);
  });
});

describe('admin wallets', () => {
  it('overview, fundings, adjustments, ledger and a balanced reconciliation report', async () => {
    const u = await customer({ balance: 300_000 });
    await buy(u.c);
    const fin = await staff(['finance']);
    const o = (await fin.c.get(`${A}/admin/wallet/overview`)).body;
    expect(o.wallets.count).toBeGreaterThan(0);
    expect(o.wallets.negative).toBe(0);
    expect(o.system.map((a) => a.code)).toContain('system:promotions');

    expect((await fin.c.get(`${A}/admin/wallet/fundings`)).status).toBe(200);

    const adj = await fin.c.post(`${A}/admin/wallet-adjustments`, {
      userId: u.publicId,
      direction: 'credit',
      amount: 50_000,
      reason: 'Goodwill credit for a delayed order',
    });
    expect(adj.status).toBe(201);
    const pending = (await fin.c.get(`${A}/admin/wallet/adjustments?status=pending`)).body.items;
    expect(pending[0]).toMatchObject({
      amount: 50_000,
      user: { id: u.publicId },
      requestedById: fin.publicId,
    });

    const ledger = (await fin.c.get(`${A}/admin/wallet/ledger?user=${u.publicId}`)).body;
    expect(ledger.items.length).toBe(2); // test funding + purchase
    for (const j of ledger.items) expect(j.entries.reduce((s, e) => s + e.amount, 0)).toBe(0);
    expect(ledger.items[0].entries.some((e) => e.userId === u.publicId)).toBe(true);

    const rec = (await fin.c.get(`${A}/admin/wallet/reconciliation`)).body;
    expect(rec.balanced).toBe(true);
    expect(rec.integrity.ok).toBe(true);
    expect(rec.closing).toBe(rec.opening + rec.net);
    const csv = await fin.c.get(`${A}/admin/wallet/reconciliation?format=csv`);
    expect(csv.text).toContain('Closing balance');

    const content = await staff(['content_manager']);
    expect((await content.c.get(`${A}/admin/wallet/overview`)).status).toBe(403);
  });
});

describe('admin promotions', () => {
  it('promo codes: create, validate, redeem, lock value once used, pause, delete unused', async () => {
    const mk = await staff(['content_manager']);
    const code = `TEST${Date.now().toString(36).toUpperCase()}`;
    const created = await mk.c.post(`${A}/admin/promo-codes`, {
      code: code.toLowerCase(),
      valueType: 'percent',
      value: 1000,
      maxDiscount: 20_000,
      description: 'Ten percent off airtime',
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ code, state: 'active', scope: { type: 'all' } });
    expect((await lastAudit('promo.create', created.body.id)).actor_id).toBe(String(mk.id));

    expect(
      (await mk.c.post(`${A}/admin/promo-codes`, { code, valueType: 'flat', value: 100 })).status,
    ).toBe(409);
    const tooMuch = await mk.c.post(`${A}/admin/promo-codes`, {
      code: `${code}X`,
      valueType: 'percent',
      value: 10_001,
    });
    expect(tooMuch.status).toBe(422);
    const backwards = await mk.c.post(`${A}/admin/promo-codes`, {
      code: `${code}Y`,
      valueType: 'flat',
      value: 100,
      startsAt: '2027-02-01T00:00:00Z',
      endsAt: '2027-01-01T00:00:00Z',
    });
    expect(backwards.body.error.details.fields.endsAt).toBeTruthy();

    const u = await customer();
    expect((await buy(u.c, { promoCode: code })).status).toBe(201);
    const list = (await mk.c.get(`${A}/admin/promo-codes?q=${code}`)).body;
    expect(list.items[0]).toMatchObject({ code, redemptions: 1, discountTotal: 10_000 });
    const red = (await mk.c.get(`${A}/admin/promo-codes/${created.body.id}/redemptions`)).body;
    expect(red.items[0]).toMatchObject({ user: { id: u.publicId }, discount: 10_000 });

    const id = created.body.id;
    expect((await mk.c.patch(`${A}/admin/promo-codes/${id}`, { value: 2000 })).status).toBe(409);
    const paused = await mk.c.patch(`${A}/admin/promo-codes/${id}`, { isActive: false });
    expect(paused.body.state).toBe('paused');
    expect((await mk.c.del(`${A}/admin/promo-codes/${id}`)).status).toBe(409);
    const bad = await buy(u.c, { promoCode: code, beneficiary: '08022222222' });
    expect(bad.status).toBe(422);

    const unused = await mk.c.post(`${A}/admin/promo-codes`, {
      code: `${code}Z`,
      valueType: 'flat',
      value: 5000,
    });
    expect((await mk.c.del(`${A}/admin/promo-codes/${unused.body.id}`)).status).toBe(204);
    expect(await lastAudit('promo.delete', unused.body.id)).toBeTruthy();

    const sup = await staff(['support']);
    expect((await sup.c.get(`${A}/admin/promo-codes`)).status).toBe(403);
  });

  it('cashback is gone; referral settings still work', async () => {
    const mk = await staff(['content_manager']);
    expect((await mk.c.get(`${A}/admin/cashback-rules`)).status).toBe(404);
    expect(
      (await mk.c.post(`${A}/admin/cashback-rules`, { name: 'Airtime 1%', percentBp: 100 })).status,
    ).toBe(404);

    const before = (await mk.c.get(`${A}/admin/referrals`)).body;
    expect(before.settings).toMatchObject({ trigger: 'first_funding', referrerBonus: 10_000 });
    expect(before.stats).toHaveProperty('paid');
    const put = await mk.c.put(`${A}/admin/referrals`, { referrerBonus: 20_000 });
    expect(put.body.settings.referrerBonus).toBe(20_000);
    expect((await mk.c.put(`${A}/admin/referrals`, { referrerBonus: 5_000_000 })).status).toBe(422);
    const a = await lastAudit('settings.update', 'referrals');
    expect(JSON.parse(a.after).referrerBonus).toBe(20_000);
    await mk.c.put(`${A}/admin/referrals`, { referrerBonus: 10_000 });
  });
});

describe('admin support inbox', () => {
  it('lists with SLA, assigns, replies with a canned reply and resolves', async () => {
    const u = await customer({ name: ['Kemi', 'Support'] });
    const t = await u.c.post(`${A}/support/tickets`, {
      subject: 'Token not received',
      category: 'transaction',
      message: 'I paid for electricity but no token came through.',
    });
    expect(t.status).toBe(201);
    const ref = t.body.ticket.reference;
    // Make it overdue: the customer wrote 10 hours ago (normal priority SLA is 8h).
    await db('support_tickets')
      .where({ reference: ref })
      .update({ last_message_at: new Date(Date.now() - 10 * 3_600_000) });

    const agent = await staff(['support']);
    const inbox = (await agent.c.get(`${A}/admin/tickets?status=open&q=${ref}`)).body;
    expect(inbox.items[0]).toMatchObject({
      reference: ref,
      status: 'awaiting_support',
      assignee: null,
      user: { id: u.publicId },
      sla: { breached: true },
    });
    expect(inbox.summary.breached).toBeGreaterThan(0);

    const agents = (await agent.c.get(`${A}/admin/support/agents`)).body;
    expect(agents.agents.map((a) => a.id)).toContain(agent.publicId);
    expect(agents.sla).toMatchObject({ high: 2, normal: 8, low: 24 });

    const assigned = await agent.c.patch(`${A}/admin/tickets/${ref}`, {
      assignedTo: agent.publicId,
      priority: 'high',
    });
    expect(assigned.body).toMatchObject({ assignee: { id: agent.publicId }, priority: 'high' });
    const a = await lastAudit('tickets.update', ref);
    expect(JSON.parse(a.after)).toMatchObject({ priority: 'high', assignedTo: agent.id });
    const notAgent = await customer();
    expect(
      (await agent.c.patch(`${A}/admin/tickets/${ref}`, { assignedTo: notAgent.publicId })).status,
    ).toBe(422);
    const mine = (await agent.c.get(`${A}/admin/tickets?assignee=me`)).body;
    expect(mine.items.map((k) => k.reference)).toContain(ref);

    const canned = await agent.c.post(`${A}/admin/canned-replies`, {
      title: 'Token resent',
      body: 'We have resent your token by SMS.',
    });
    expect(canned.status).toBe(201);
    expect((await agent.c.get(`${A}/admin/canned-replies`)).body.items.map((c) => c.id)).toContain(
      canned.body.id,
    );

    const edited = await agent.c.patch(`${A}/admin/canned-replies/${canned.body.id}`, {
      title: 'Token resent by SMS',
    });
    expect(edited.status).toBe(200);
    expect(await lastAudit('canned_reply.update', canned.body.id)).toBeTruthy();

    const reply = await agent.c.post(`${A}/admin/tickets/${ref}/reply`, {
      message: canned.body.body,
      status: 'resolved',
    });
    expect(reply.status).toBe(200);
    expect(reply.body.status).toBe('resolved');
    expect(reply.body.sla).toBeNull();
    expect(reply.body.messages.at(-1)).toMatchObject({ fromStaff: true });
    expect(reply.body.customer).toMatchObject({ id: u.publicId, email: u.email });
    expect(await lastAudit('tickets.reply', ref)).toBeTruthy();

    // The customer sees the reply from "Support team".
    const mineView = (await u.c.get(`${A}/support/tickets/${ref}`)).body.ticket;
    expect(mineView.messages.at(-1).author).toBe('Support team');
    expect(mineView.status).toBe('resolved');

    expect((await agent.c.del(`${A}/admin/canned-replies/${canned.body.id}`)).status).toBe(204);
    expect(await lastAudit('canned_reply.delete', canned.body.id)).toBeTruthy();

    const mk = await staff(['content_manager']);
    expect((await mk.c.get(`${A}/admin/tickets`)).status).toBe(403);
  });
});

describe('admin notifications', () => {
  it('previews a segment, sends a broadcast, logs delivery; schedules and cancels', async () => {
    const u = await customer({ balance: 987_654_321 });
    const mk = await staff(['content_manager']);
    const segment = { audience: 'all', minBalance: 987_654_321 };
    const preview = await mk.c.post(`${A}/admin/broadcasts/preview`, { segment });
    expect(preview.body.recipients).toBe(1);

    const b = await mk.c.post(`${A}/admin/broadcasts`, {
      title: 'Service notice',
      body: 'Electricity purchases may be slow tonight.',
      kind: 'service',
      segment,
      channels: { email: true, sms: true },
    });
    expect(b.status).toBe(201);
    expect(b.body).toMatchObject({ status: 'draft', recipients: 1 });
    expect(await lastAudit('broadcast.create', b.body.id)).toBeTruthy();

    const sent = await mk.c.post(`${A}/admin/broadcasts/${b.body.id}/send`);
    expect(sent.status).toBe(202);
    let final;
    for (let i = 0; i < 50; i++) {
      final = (await mk.c.get(`${A}/admin/broadcasts/${b.body.id}`)).body;
      if (final.status === 'sent') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(final).toMatchObject({ status: 'sent', recipients: 1 });
    await new Promise((r) => setTimeout(r, 200)); // message log writes are fire-and-forget
    final = (await mk.c.get(`${A}/admin/broadcasts/${b.body.id}`)).body;
    expect(final.delivery.email.captured).toBe(1);
    expect(final.delivery.sms.captured).toBe(1);
    const inbox = (await u.c.get(`${A}/notifications`)).body;
    expect(inbox.items[0]).toMatchObject({ type: 'broadcast', title: 'Service notice' });
    expect((await mk.c.post(`${A}/admin/broadcasts/${b.body.id}/send`)).status).toBe(409);

    const log = (await mk.c.get(`${A}/admin/message-log?broadcastId=${b.body.id}`)).body;
    expect(log.items).toHaveLength(2);
    expect(log.items.find((m) => m.channel === 'email').recipient).toMatch(/^.{2}\*\*\*@/);
    expect(log.items.find((m) => m.channel === 'sms').recipient).not.toContain(u.phone.slice(4, 8));

    const later = await mk.c.post(`${A}/admin/broadcasts`, {
      title: 'Weekend offer',
      body: '5% cashback on data this weekend.',
      segment,
      scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    expect(later.body.status).toBe('scheduled');
    expect(
      (
        await mk.c.post(`${A}/admin/broadcasts`, {
          ...later.body,
          id: undefined,
          scheduledAt: new Date().toISOString(),
        })
      ).status,
    ).toBe(422);
    // The job sends it once due.
    await db('broadcasts')
      .where({ id: later.body.id })
      .update({ scheduled_at: new Date(Date.now() - 1000) });
    const { JOBS } = await import('../../src/jobs/index.js');
    expect((await JOBS.broadcasts(db)).started).toBe(1);
    expect((await mk.c.get(`${A}/admin/broadcasts/${later.body.id}`)).body.status).toBe('sent');
    expect((await mk.c.post(`${A}/admin/broadcasts/${later.body.id}/cancel`)).status).toBe(409);

    const draft = await mk.c.post(`${A}/admin/broadcasts`, {
      title: 'Draft',
      body: 'Not yet',
      segment,
    });
    const renamed = await mk.c.patch(`${A}/admin/broadcasts/${draft.body.id}`, {
      title: 'Draft (edited)',
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.title).toBe('Draft (edited)');
    const cancelled = await mk.c.post(`${A}/admin/broadcasts/${draft.body.id}/cancel`);
    expect(cancelled.body.status).toBe('cancelled');

    const templates = (await mk.c.get(`${A}/admin/message-templates`)).body.items;
    expect(templates.map((t) => t.key)).toContain('notice');
    expect(templates.find((t) => t.key === 'verify_email').subject).toContain('482913');

    const sup = await staff(['support']);
    expect((await sup.c.get(`${A}/admin/broadcasts`)).status).toBe(403);
  });
});
