import http from 'node:http';
import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { previewCatalogue, confirmCatalogueImport } from '../../src/catalogue/importer.js';
import { setSetting } from '../../src/services/settings.js';
import { DEFAULT_SETTINGS } from '../../src/content/defaults.js';
import { startMockVtpass } from '../mocks/vtpass.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, buy, lastAudit } = fixtures(db, app);
const DEFAULTS = Object.fromEntries(DEFAULT_SETTINGS.map((s) => [s.key, s.value]));
let vt;
let termii;

beforeAll(async () => {
  vt = await startMockVtpass({ port: 4197 });
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
  // A stand-in for Termii's balance endpoint.
  termii = http.createServer((req, res) => {
    const ok = new URL(req.url, 'http://x').searchParams.get('api_key') === 'TL-good-key-123';
    res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(ok ? { balance: 1234.5, currency: 'NGN' } : { message: 'Invalid key' }));
  });
  await new Promise((r) => termii.listen(4194, r));
});
afterAll(async () => {
  await vt.close();
  await new Promise((r) => termii.close(r));
  await db.destroy();
});
// Settings these tests change go back to their defaults.
afterEach(async () => {
  for (const k of ['maintenance.enabled', 'app.minVersion', 'features', 'auth.sessions'])
    await setSetting(db, k, DEFAULTS[k]);
});

describe('admin settings', () => {
  it('validates, needs a reason for money rules, audits, and refuses locked keys', async () => {
    const admin = await staff(['admin']);
    const list = (await admin.c.get(`${A}/admin/settings`)).body;
    expect(list.groups.map((g) => g.key)).toEqual([
      'site',
      'limits',
      'funding',
      'security',
      'platform',
    ]);
    // One limit for every customer; the old verification tiers are gone.
    const limits = list.items.find((i) => i.key === 'spend.limits');
    expect(limits).toMatchObject({ money: true, group: 'limits' });
    expect(limits.value).toEqual({ dailyLimit: 500_000_000, maxBalance: null });
    expect(list.items.find((i) => i.key === 'kyc.tiers')).toBeUndefined();

    const noReason = await admin.c.put(`${A}/admin/settings/wallet.limits`, {
      value: { minFunding: 10_000, maxFunding: 60_000_000 },
    });
    expect(noReason.status).toBe(422);
    expect(noReason.body.error.details.fields.reason).toBeTruthy();
    const bad = await admin.c.put(`${A}/admin/settings/wallet.limits`, {
      value: { minFunding: 90_000_000, maxFunding: 60_000_000 },
      reason: 'Testing the limits',
    });
    expect(bad.body.error.details.fields.maxFunding).toBeTruthy();
    const ok = await admin.c.put(`${A}/admin/settings/wallet.limits`, {
      value: { minFunding: 10_000, maxFunding: 60_000_000 },
      reason: 'Raise the funding ceiling for agents',
    });
    expect(ok.status).toBe(200);
    const a = await lastAudit('settings.update', 'wallet.limits');
    expect(JSON.parse(a.after)).toMatchObject({
      value: { maxFunding: 60_000_000 },
      reason: 'Raise the funding ceiling for agents',
    });
    await setSetting(db, 'wallet.limits', DEFAULTS['wallet.limits']);

    expect((await admin.c.put(`${A}/admin/settings/site.currency`, { value: 'USD' })).status).toBe(
      409,
    );
    expect((await admin.c.put(`${A}/admin/settings/nope`, { value: 1 })).status).toBe(404);
    const flags = await admin.c.put(`${A}/admin/settings/features`, {
      value: { promoCodes: 'yes' },
    });
    expect(flags.status).toBe(422);

    const fin = await staff(['finance']);
    expect((await fin.c.get(`${A}/admin/settings`)).status).toBe(403);
  });

  it('maintenance mode stops customer changes but not staff or browsing', async () => {
    const admin = await staff(['admin']);
    const u = await customer();
    await admin.c.put(`${A}/admin/settings/maintenance.enabled`, { value: true });
    const boot = (await u.c.get(`${A}/bootstrap`)).body;
    expect(boot.maintenance).toBe(true);
    expect(boot.maintenanceMessage).toMatch(/maintenance/);
    const blocked = await buy(u.c);
    expect(blocked.status).toBe(503);
    expect(blocked.body.error.code).toBe('MAINTENANCE');
    expect((await u.c.get(`${A}/dashboard`)).status).toBe(200);
    // Staff can still act (here: change a setting back).
    expect(
      (await admin.c.put(`${A}/admin/settings/maintenance.enabled`, { value: false })).status,
    ).toBe(200);
    expect((await buy(u.c)).status).toBe(201);
  });

  it('asks old mobile apps to update and honours feature switches', async () => {
    const admin = await staff(['admin']);
    await admin.c.put(`${A}/admin/settings/app.minVersion`, {
      value: { ios: '1.0.0', android: '1.2.0' },
    });
    const u = await customer();
    const old = await u.c.get(`${A}/dashboard`, {
      headers: { 'X-App-Platform': 'android', 'X-App-Version': '1.1.9' },
    });
    expect(old.status).toBe(426);
    expect(old.body.error.details.minVersion).toBe('1.2.0');
    const current = await u.c.get(`${A}/dashboard`, {
      headers: { 'X-App-Platform': 'android', 'X-App-Version': '1.10.0' },
    });
    expect(current.status).toBe(200);
    expect((await u.c.get(`${A}/bootstrap`)).body.minAppVersion.android).toBe('1.2.0');

    await admin.c.put(`${A}/admin/settings/features`, {
      value: { scheduledPurchases: false, promoCodes: false, gasOil: false, loyalty: false },
    });
    const sched = await u.c.post(`${A}/scheduled-purchases`, {
      service: 'mtn',
      beneficiary: '08011111111',
      amount: 100_000,
      frequency: 'weekly',
      pin: '2580',
    });
    expect(sched.body.error.code).toBe('FEATURE_OFF');
    const promo = await buy(u.c, { promoCode: 'ANYTHING' });
    expect(promo.body.error.details.fields.promoCode).toMatch(/aren’t available/);
  });

  it('signs staff out after the idle timeout', async () => {
    const admin = await staff(['admin']);
    await admin.c.put(`${A}/admin/settings/auth.sessions`, {
      value: { rememberDays: 30, shortHours: 24, staffIdleMinutes: 20 },
    });
    expect(
      (
        await admin.c.put(`${A}/admin/settings/auth.sessions`, {
          value: { rememberDays: 30, shortHours: 24, staffIdleMinutes: 5 },
        })
      ).status,
    ).toBe(422);
    await db('refresh_tokens')
      .where({ user_id: admin.id })
      .whereNull('revoked_at')
      .update({ created_at: new Date(Date.now() - 25 * 60_000) });
    const r = await admin.c.post(`${A}/auth/refresh`);
    expect(r.status).toBe(401);
    const row = await db('refresh_tokens')
      .where({ user_id: admin.id })
      .orderBy('id', 'desc')
      .first();
    expect(row.revoked_reason).toBe('idle');

    // Customers aren't affected.
    const u = await customer();
    await db('refresh_tokens')
      .where({ user_id: u.id })
      .update({ created_at: new Date(Date.now() - 25 * 60_000) });
    expect((await u.c.post(`${A}/auth/refresh`)).status).toBe(200);
  });
});

describe('admin integrations', () => {
  it('stores keys encrypted, shows them masked, and tests them', async () => {
    const sa = await staff(['super_admin']);
    const list = (await sa.c.get(`${A}/admin/integrations`)).body.items;
    expect(list.map((i) => i.provider)).toEqual(
      expect.arrayContaining([
        'paystack',
        'vtpass',
        'termii',
        'smtp',
        'apns',
        'captcha',
        'monnify',
      ]),
    );

    const saved = await sa.c.put(`${A}/admin/integrations/termii`, {
      enabled: true,
      secrets: { apiKey: 'TL-good-key-123' },
      public: { senderId: 'NineEnergy', baseUrl: 'http://127.0.0.1:4194' },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.secrets.apiKey).toBe('****-123');
    const row = await db('integrations').where({ provider: 'termii' }).first();
    expect(row.secret_config).not.toContain('TL-good-key-123');
    const a = await lastAudit('integration.update', 'termii');
    expect(a.after).not.toContain('TL-good-key-123');
    expect(JSON.parse(a.after).changedSecrets).toEqual(['apiKey']);

    const test = (await sa.c.post(`${A}/admin/integrations/termii/test`)).body;
    expect(test).toMatchObject({ ok: true });
    expect(test.message).toContain('1234.5');

    // Blank secret keeps the saved one; a wrong one fails the test.
    await sa.c.put(`${A}/admin/integrations/termii`, {
      enabled: true,
      secrets: { apiKey: '' },
      public: { senderId: 'NineEnergy', baseUrl: 'http://127.0.0.1:4194' },
    });
    expect((await sa.c.post(`${A}/admin/integrations/termii/test`)).body.ok).toBe(true);
    await sa.c.put(`${A}/admin/integrations/termii`, {
      enabled: false,
      secrets: { apiKey: 'TL-wrong-key-999' },
      public: { baseUrl: 'http://127.0.0.1:4194' },
    });
    const wrong = (await sa.c.post(`${A}/admin/integrations/termii/test`)).body;
    expect(wrong).toMatchObject({ ok: false, message: 'Invalid key' });
    await db('integrations').where({ provider: 'termii' }).del();

    // APNs: the key is checked on save and the test signs a token locally.
    const badKey = await sa.c.put(`${A}/admin/integrations/apns`, {
      enabled: true,
      secrets: { privateKey: 'not a key' },
      public: { keyId: 'ABC123DEFG', teamId: 'TEAM123456', bundleId: 'com.thenineenergy.app' },
    });
    expect(badKey.status).toBe(422);
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    await sa.c.put(`${A}/admin/integrations/apns`, {
      enabled: true,
      secrets: { privateKey: pem },
      public: { keyId: 'ABC123DEFG', teamId: 'TEAM123456', bundleId: 'com.thenineenergy.app' },
    });
    expect((await sa.c.post(`${A}/admin/integrations/apns/test`)).body.ok).toBe(true);
    const apns = (await sa.c.get(`${A}/admin/integrations`)).body.items.find(
      (i) => i.provider === 'apns',
    );
    expect(apns.secrets.privateKey).toMatch(/^\*\*\*\*/);
    expect(JSON.stringify(apns)).not.toContain('PRIVATE KEY');
    await db('integrations').where({ provider: 'apns' }).del();

    // Saving with nothing new is fine (disabled, no keys).
    expect((await sa.c.put(`${A}/admin/integrations/termii`, { enabled: false })).status).toBe(200);
    await db('integrations').where({ provider: 'termii' }).del();
    // Identity checks are gone with KYC.
    const providers = (await sa.c.get(`${A}/admin/integrations`)).body.items.map((i) => i.provider);
    expect(providers).not.toContain('kyc');

    const admin = await staff(['admin']);
    expect((await admin.c.get(`${A}/admin/integrations`)).status).toBe(403);
  });
});

describe('admin roles and staff', () => {
  it('creates custom roles, grants staff access, and guards Super Admin', async () => {
    const sa = await staff(['super_admin']);
    const roles = (await sa.c.get(`${A}/admin/roles`)).body;
    expect(roles.items.find((r) => r.name === 'super_admin')).toMatchObject({ locked: true });
    expect(roles.permissions.flatMap((g) => g.items).length).toBeGreaterThan(20);

    const name = `auditor_${Date.now().toString(36)}`;
    const role = await sa.c.post(`${A}/admin/roles`, {
      name,
      label: 'Auditor',
      permissions: ['audit.read', 'reports.view'],
    });
    expect(role.status).toBe(201);
    expect(role.body).toMatchObject({ isSystem: false, members: 0 });
    expect(
      (
        await sa.c.patch(
          `${A}/admin/roles/${roles.items.find((r) => r.name === 'super_admin').id}`,
          {
            permissions: ['audit.read'],
          },
        )
      ).status,
    ).toBe(409);
    const finance = roles.items.find((r) => r.name === 'finance');
    expect(
      (await sa.c.patch(`${A}/admin/roles/${finance.id}`, { label: 'Money people' })).status,
    ).toBe(409);

    const relabelled = await sa.c.patch(`${A}/admin/roles/${role.body.id}`, {
      label: 'Field agents',
      permissions: ['users.read'],
    });
    expect(relabelled.status).toBe(200);
    expect(JSON.parse((await lastAudit('role.update', role.body.id)).after)).toMatchObject({
      permissions: ['users.read'],
    });

    const u = await customer();
    const granted = await sa.c.put(`${A}/admin/staff`, { email: u.email, roles: [name] });
    expect(granted.body).toMatchObject({ isStaff: true, roles: expect.arrayContaining([name]) });
    expect(JSON.parse((await lastAudit('staff.roles', u.publicId)).after).roles).toContain(name);
    expect((await sa.c.get(`${A}/admin/staff`)).body.items.map((s) => s.id)).toContain(u.publicId);
    expect((await sa.c.del(`${A}/admin/roles/${role.body.id}`)).status).toBe(409);

    // Removing every staff role signs them out.
    const before = (await db('users').where({ id: u.id }).first()).token_version;
    await sa.c.put(`${A}/admin/staff`, { userId: u.publicId, roles: [] });
    expect((await db('users').where({ id: u.id }).first()).token_version).toBe(before + 1);
    expect((await sa.c.del(`${A}/admin/roles/${role.body.id}`)).status).toBe(204);

    expect((await sa.c.put(`${A}/admin/staff`, { userId: sa.publicId, roles: [] })).status).toBe(
      403,
    );
    const roleAdmin = await staff(['admin', 'super_admin']);
    const other = await customer();
    expect(
      (await roleAdmin.c.put(`${A}/admin/staff`, { email: other.email, roles: ['super_admin'] }))
        .status,
    ).toBe(200);
    await roleAdmin.c.put(`${A}/admin/staff`, { email: other.email, roles: [] });

    const admin = await staff(['admin']);
    expect((await admin.c.get(`${A}/admin/roles`)).status).toBe(403);
    expect(
      (await sa.c.put(`${A}/admin/staff`, { email: 'nobody@example.invalid', roles: ['support'] }))
        .status,
    ).toBe(404);
  });

  it('only a Super Admin can grant Super Admin', async () => {
    const roleName = `rolemgr_${Date.now().toString(36)}`;
    const sa = await staff(['super_admin']);
    await sa.c.post(`${A}/admin/roles`, {
      name: roleName,
      label: 'Role manager',
      permissions: ['roles.manage'],
    });
    const mgr = await staff([roleName]);
    const u = await customer();
    const res = await mgr.c.put(`${A}/admin/staff`, { email: u.email, roles: ['super_admin'] });
    expect(res.status).toBe(403);
    expect(
      (await mgr.c.put(`${A}/admin/staff`, { email: u.email, roles: ['support'] })).status,
    ).toBe(200);
  });
});

describe('audit log and system health', () => {
  it('filters, shows before/after, exports; health lists jobs and migrations', async () => {
    const admin = await staff(['admin']);
    await admin.c.put(`${A}/admin/settings/notifications.thresholds`, {
      value: { lowBalance: 60_000 },
    });
    await setSetting(db, 'notifications.thresholds', DEFAULTS['notifications.thresholds']);

    const list = (
      await admin.c.get(`${A}/admin/audit-logs?action=settings.&actor=${admin.publicId}`)
    ).body;
    expect(list.items[0]).toMatchObject({
      action: 'settings.update',
      entityId: 'notifications.thresholds',
      actor: { id: admin.publicId },
    });
    expect(list.entityTypes).toContain('setting');
    const entry = (await admin.c.get(`${A}/admin/audit-logs/${list.items[0].id}`)).body;
    expect(entry.before.value.lowBalance).toBe(50_000);
    expect(entry.after.value.lowBalance).toBe(60_000);
    const csv = await admin.c.get(`${A}/admin/audit-logs/export.csv?action=settings.`);
    expect(csv.text).toContain('settings.update');
    expect(await lastAudit('audit.export')).toBeTruthy();

    const h = (await admin.c.get(`${A}/admin/system`)).body;
    expect(h.database.migrations.pending).toEqual([]);
    expect(h.jobs.map((j) => j.name)).toContain('ledger-integrity');
    expect(h.app.node).toMatch(/^v\d+/);
    const run = (await admin.c.post(`${A}/admin/system/jobs/ledger-integrity/run`)).body;
    expect(run.result.ok).toBe(true);
    expect(await lastAudit('system.run_job', 'ledger-integrity')).toBeTruthy();
    expect((await admin.c.post(`${A}/admin/system/jobs/nope/run`)).status).toBe(404);

    const sup = await staff(['support']);
    expect((await sup.c.get(`${A}/admin/audit-logs`)).status).toBe(403);
  });
});

describe('admin reports', () => {
  it('builds every report and exports CSV, Excel and PDF', async () => {
    const u = await customer({ name: ['Report', 'Topbuyer'] });
    await buy(u.c, { amount: 500_000 });
    await buy(u.c, { beneficiary: '08099999999' }); // fails
    const fin = await staff(['finance']);

    const sales = (await fin.c.get(`${A}/admin/reports/sales`)).body;
    expect(sales.summary.find((s) => s.label === 'Revenue').value).toBeGreaterThanOrEqual(500_000);
    const trend = sales.sections[0];
    expect(trend.rows.length).toBe(sales.period.days);
    expect(trend.totals.revenue).toBe(trend.rows.reduce((s, r) => s + r.revenue, 0));
    const monthly = (await fin.c.get(`${A}/admin/reports/sales?groupBy=month`)).body;
    expect(monthly.groupBy).toBe('month');
    expect(monthly.sections[0].rows[0].period).toMatch(/^\d{4}-\d{2}$/);

    const profit = (await fin.c.get(`${A}/admin/reports/profit`)).body;
    expect(profit.sections[0].totals.profit).toBe(profit.summary[0].value);
    const top = (await fin.c.get(`${A}/admin/reports/top-users`)).body;
    expect(top.sections[0].rows.map((r) => r.id)).toContain(u.publicId);
    const failures = (await fin.c.get(`${A}/admin/reports/failures`)).body;
    expect(failures.summary[0].value).toBeGreaterThan(0);
    for (const kind of ['funding', 'referrals'])
      expect((await fin.c.get(`${A}/admin/reports/${kind}`)).status).toBe(200);

    const csv = await fin.c.get(`${A}/admin/reports/sales?format=csv`);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('Revenue (NGN)');
    const xlsx = await fin.c.get(`${A}/admin/reports/profit?format=xlsx`);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
    expect(xlsx.headers['content-disposition']).toMatch(/nine-profit-.*\.xlsx/);
    const pdf = await fin.c.get(`${A}/admin/reports/top-users?format=pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(await lastAudit('reports.export', 'top-users')).toBeTruthy();

    expect((await fin.c.get(`${A}/admin/reports/nope`)).status).toBe(404);
    const bad = await fin.c.get(`${A}/admin/reports/sales?from=2025-01-01&to=2026-12-31`);
    expect(bad.status).toBe(422);
    const sup = await staff(['support']);
    expect((await sup.c.get(`${A}/admin/reports/sales`)).status).toBe(403);
  });
});
