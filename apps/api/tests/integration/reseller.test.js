import http from 'node:http';
import crypto from 'node:crypto';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { previewCatalogue, confirmCatalogueImport } from '../../src/catalogue/importer.js';
import { deliverDue } from '../../src/reseller/webhooks.js';
import { startMockVtpass } from '../mocks/vtpass.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, lastAudit, balanceOf } = fixtures(db, app);
let mock;
let receiver;
let hookUrl;
const received = [];
let answer = 200;

const waitFor = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
};

beforeAll(async () => {
  mock = await startMockVtpass({ port: 4197 });
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
  receiver = http
    .createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received.push({ headers: req.headers, body });
        res.writeHead(answer).end('ok');
      });
    })
    .listen(0);
  hookUrl = `http://127.0.0.1:${receiver.address().port}/hooks/nine`;
});

afterAll(async () => {
  await mock?.close();
  receiver?.close();
  await db.destroy();
});

const api = (key) => ({
  get: (p) => request(app).get(`${A}/reseller${p}`).set('X-API-Key', key),
  post: (p, body) => request(app).post(`${A}/reseller${p}`).set('X-API-Key', key).send(body),
});

/** A customer who asked for, and was given, reseller pricing. */
async function reseller(admin) {
  const c = await customer({ balance: 5_000_000 });
  const asked = await c.c.post(`${A}/me/tier-request`, {
    tier: 'reseller',
    businessName: 'Kano Top-up Hub',
    monthlyVolume: '2m_10m',
    useCase: 'Airtime for our shop customers',
  });
  expect(asked.status).toBe(201);
  const approved = await admin.c.post(
    `${A}/admin/tier-requests/${asked.body.request.id}/approve`,
    {},
  );
  expect(approved.status).toBe(200);
  return c;
}

describe('reseller API', () => {
  it('customers ask to upgrade; staff approve or decline (audited)', async () => {
    const admin = await staff(['super_admin']);
    const c = await customer({ balance: 0 });
    expect(
      (await c.c.post(`${A}/me/api-keys`, { name: 'Shop', scopes: ['read'] })).body.error.code,
    ).toBe('RESELLER_ONLY');
    const bad = await c.c.post(`${A}/me/tier-request`, { tier: 'reseller', businessName: '' });
    expect(bad.status).toBe(422);
    const asked = await c.c.post(`${A}/me/tier-request`, {
      tier: 'agent',
      businessName: 'Ada Stores',
    });
    expect(asked.status).toBe(201);
    expect(
      (await c.c.post(`${A}/me/tier-request`, { tier: 'agent', businessName: 'Ada' })).status,
    ).toBe(409);

    const queue = await admin.c.get(`${A}/admin/tier-requests`);
    expect(queue.body.items.some((r) => r.id === asked.body.request.id)).toBe(true);
    const noReason = await admin.c.post(
      `${A}/admin/tier-requests/${asked.body.request.id}/reject`,
      {},
    );
    expect(noReason.status).toBe(422);
    const rejected = await admin.c.post(
      `${A}/admin/tier-requests/${asked.body.request.id}/reject`,
      {
        note: 'Please complete Tier 2 verification first.',
      },
    );
    expect(rejected.body.status).toBe('rejected');
    expect(
      JSON.parse((await lastAudit('tier_request.reject', asked.body.request.id)).after).note,
    ).toMatch(/Tier 2/);
    expect((await db('users').where({ id: c.id }).first()).tier).toBe('customer');
    const again = await admin.c.post(
      `${A}/admin/tier-requests/${asked.body.request.id}/approve`,
      {},
    );
    expect(again.status).toBe(409);
    expect((await c.c.get(`${A}/me/developer`)).body.request.status).toBe('rejected');

    // A second try, approved: pricing tier changes and the customer is told.
    const second = await c.c.post(`${A}/me/tier-request`, {
      tier: 'agent',
      businessName: 'Ada Stores',
    });
    await admin.c.post(`${A}/admin/tier-requests/${second.body.request.id}/approve`, {});
    expect((await db('users').where({ id: c.id }).first()).tier).toBe('agent');
    const audited = await lastAudit('tier_request.approve', second.body.request.id);
    expect(Number(audited.actor_id)).toBe(admin.id);
    await waitFor(() =>
      db('notifications').where({ user_id: c.id, type: 'tier.approved' }).first(),
    );

    const support = await staff(['content_manager']);
    expect((await support.c.get(`${A}/admin/tier-requests`)).status).toBe(403);
  });

  it('keys are shown once, stored hashed, scoped, IP-limited and revocable', async () => {
    const admin = await staff(['super_admin']);
    const c = await reseller(admin);
    const made = await c.c.post(`${A}/me/api-keys`, { name: 'Read only', scopes: ['read'] });
    expect(made.status).toBe(201);
    const key = made.body.secret;
    expect(key).toMatch(/^nk_[a-z0-9]{12}_[A-Za-z0-9_-]{40}$/);
    const row = await db('api_keys').where({ id: made.body.key.id }).first();
    expect(row.secret_hash).not.toContain(key.slice(16));
    expect(JSON.stringify((await c.c.get(`${A}/me/developer`)).body)).not.toContain(key);
    expect((await lastAudit('api_key.create', made.body.key.id)).after).not.toContain(key);

    const bal = await api(key).get('/balance');
    expect(bal.status).toBe(200);
    expect(bal.body).toMatchObject({ balance: 5_000_000, currency: 'NGN', tier: 'reseller' });
    const services = await api(key).get('/services');
    expect(services.body.categories.length).toBeGreaterThan(0);
    expect((await api(key).get('/services/mtn')).body.service.code).toBe('mtn');

    const buy = await api(key).post('/purchases', {
      reference: 'order-0001',
      service: 'mtn',
      beneficiary: '08011111111',
      amount: 10_000,
    });
    expect(buy.status).toBe(403);
    expect(buy.body.error.code).toBe('SCOPE_REQUIRED');

    expect((await api('nk_nope').get('/balance')).status).toBe(401);
    expect(
      (await api(key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A')).get('/balance')).status,
    ).toBe(401);
    expect((await request(app).get(`${A}/reseller/balance`)).status).toBe(401);

    const ipKey = await c.c.post(`${A}/me/api-keys`, {
      name: 'Office only',
      scopes: ['read'],
      ipAllowlist: ['102.89.0.0/16'],
    });
    const blocked = await api(ipKey.body.secret).get('/balance');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('IP_NOT_ALLOWED');
    const local = await c.c.post(`${A}/me/api-keys`, {
      name: 'Local',
      scopes: ['read'],
      ipAllowlist: ['127.0.0.1', '::1'],
    });
    expect((await api(local.body.secret).get('/balance')).status).toBe(200);
    expect(
      (
        await c.c.post(`${A}/me/api-keys`, {
          name: 'Bad',
          scopes: ['read'],
          ipAllowlist: ['300.1.1.1'],
        })
      ).status,
    ).toBe(422);

    // Owner revokes one; staff revoke another with a reason.
    expect((await c.c.del(`${A}/me/api-keys/${made.body.key.id}`)).status).toBe(200);
    expect((await api(key).get('/balance')).body.error.message).toMatch(/revoked/);
    const noReason = await admin.c.post(
      `${A}/admin/users/${c.publicId}/api-keys/${local.body.key.id}/revoke`,
      {},
    );
    expect(noReason.status).toBe(422);
    const revoked = await admin.c.post(
      `${A}/admin/users/${c.publicId}/api-keys/${local.body.key.id}/revoke`,
      {
        reason: 'Reported leaked in a support ticket',
      },
    );
    expect(revoked.body.key.revokedAt).toBeTruthy();
    expect(JSON.parse((await lastAudit('api_key.revoke', local.body.key.id)).after).reason).toMatch(
      /leaked/,
    );
    expect((await api(local.body.secret).get('/balance')).status).toBe(401);
    const view = await admin.c.get(`${A}/admin/users/${c.publicId}/developer`);
    expect(view.body.keys).toHaveLength(3);

    // Demoted accounts and a switched-off API stop working.
    const live = await c.c.post(`${A}/me/api-keys`, { name: 'Live', scopes: ['read'] });
    expect((await api(live.body.secret).get('/balance')).status).toBe(200);
    const off = await admin.c.put(`${A}/admin/settings/resellerApi`, {
      value: { enabled: false, requestsPerMinute: 60 },
    });
    expect(off.status).toBe(200);
    try {
      expect((await api(live.body.secret).get('/balance')).body.error.code).toBe('API_DISABLED');
    } finally {
      await admin.c.put(`${A}/admin/settings/resellerApi`, {
        value: { enabled: true, requestsPerMinute: 60 },
      });
    }
    await db('users').where({ id: c.id }).update({ tier: 'customer' });
    expect((await api(live.body.secret).get('/balance')).body.error.code).toBe('RESELLER_ONLY');
  });

  it('purchases are idempotent per reference and report back by signed webhook', async () => {
    const admin = await staff(['super_admin']);
    const c = await reseller(admin);
    const hook = await c.c.put(`${A}/me/webhook`, { url: hookUrl });
    expect(hook.status).toBe(200);
    const secret = hook.body.secret;
    expect(secret).toMatch(/^whsec_/);
    expect((await c.c.get(`${A}/me/developer`)).body.webhook).toMatchObject({
      url: hookUrl,
      isActive: true,
    });
    expect(JSON.stringify((await c.c.get(`${A}/me/developer`)).body)).not.toContain(secret);

    const test = await c.c.post(`${A}/me/webhook/test`);
    expect(test.body.result.ok).toBe(true);
    expect(JSON.parse(received.at(-1).body).event).toBe('ping');

    const { secret: key } = (
      await c.c.post(`${A}/me/api-keys`, { name: 'Server', scopes: ['read', 'purchase'] })
    ).body;
    const before = await balanceOf(c.id);
    const ref = `ord-${crypto.randomBytes(4).toString('hex')}`;
    const body = { reference: ref, service: 'mtn', beneficiary: '08011111111', amount: 20_000 };
    const first = await api(key).post('/purchases', body);
    expect(first.status).toBe(201);
    expect(first.body.transaction).toMatchObject({
      clientReference: ref,
      status: 'successful',
      service: 'mtn',
    });
    const again = await api(key).post('/purchases', body);
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);
    expect(again.body.transaction.reference).toBe(first.body.transaction.reference);
    expect(await balanceOf(c.id)).toBe(before - first.body.transaction.total);
    const t = await db('transactions')
      .where({ reference: first.body.transaction.reference })
      .first();
    expect(t.channel).toBe('api');

    const got = await waitFor(() =>
      received.find((r) => JSON.parse(r.body).data?.clientReference === ref),
    );
    const payload = JSON.parse(got.body);
    expect(payload.event).toBe('transaction.successful');
    const [, ts, v1] = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(got.headers['x-nine-signature']);
    expect(crypto.createHmac('sha256', secret).update(`${ts}.${got.body}`).digest('hex')).toBe(v1);

    const lookup = await api(key).get(`/purchases/${ref}`);
    expect(lookup.body.transaction.reference).toBe(first.body.transaction.reference);
    expect((await api(key).get('/purchases?status=successful')).body.total).toBe(1);
    expect((await api(key).get('/purchases/nothing-here')).status).toBe(404);

    // A failed order is refunded and reported as transaction.failed.
    const failRef = `ord-${crypto.randomBytes(4).toString('hex')}`;
    const failed = await api(key).post('/purchases', {
      ...body,
      reference: failRef,
      beneficiary: '08099998888',
    });
    expect(failed.body.transaction.status).toBe('failed');
    const failHook = await waitFor(() =>
      received.find((r) => JSON.parse(r.body).data?.clientReference === failRef),
    );
    expect(JSON.parse(failHook.body).event).toBe('transaction.failed');

    const bad = await api(key).post('/purchases', { ...body, reference: 'x' });
    expect(bad.status).toBe(422);
    expect(bad.body.error.details.fields.reference).toBeTruthy();
  });

  it('failed deliveries are retried with back-off', async () => {
    const admin = await staff(['super_admin']);
    const c = await reseller(admin);
    await c.c.put(`${A}/me/webhook`, { url: hookUrl });
    const { secret: key } = (
      await c.c.post(`${A}/me/api-keys`, { name: 'Server', scopes: ['read', 'purchase'] })
    ).body;
    answer = 500;
    try {
      const ref = `ord-${crypto.randomBytes(4).toString('hex')}`;
      await api(key).post('/purchases', {
        reference: ref,
        service: 'mtn',
        beneficiary: '08011111111',
        amount: 10_000,
      });
      const endpoint = await db('webhook_endpoints').where({ user_id: c.id }).first();
      const d = await waitFor(() =>
        db('webhook_deliveries').where({ endpoint_id: endpoint.id, attempts: 1 }).first(),
      );
      expect(d).toMatchObject({ status: 'pending', last_status_code: 500 });
      expect(new Date(d.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 30_000);

      answer = 200;
      await db('webhook_deliveries')
        .where({ id: d.id })
        .update({ next_attempt_at: new Date(Date.now() - 1000) });
      await deliverDue(db);
      const done = await db('webhook_deliveries').where({ id: d.id }).first();
      expect(done).toMatchObject({ status: 'delivered', attempts: 2 });
      const log = (await c.c.get(`${A}/me/developer`)).body.deliveries;
      expect(log[0]).toMatchObject({
        event: 'transaction.successful',
        status: 'delivered',
        attempts: 2,
      });
    } finally {
      answer = 200;
    }

    const rotated = await c.c.post(`${A}/me/webhook/rotate`);
    expect(rotated.body.secret).toMatch(/^whsec_/);
    expect((await c.c.put(`${A}/me/webhook`, { url: 'ftp://example.com' })).status).toBe(422);
    expect((await c.c.del(`${A}/me/webhook`)).status).toBe(200);
    expect((await c.c.get(`${A}/me/developer`)).body.webhook).toBeFalsy();
  });
});
