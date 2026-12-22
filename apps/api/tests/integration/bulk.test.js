import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { previewCatalogue, confirmCatalogueImport } from '../../src/catalogue/importer.js';
import { resumeBatches } from '../../src/orders/bulk.js';
import { checkLedgerIntegrity } from '../../src/wallet/ledger.js';
import { startMockVtpass } from '../mocks/vtpass.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, balanceOf } = fixtures(db, app);
let mock;

const waitFor = async (fn, ms = 10_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
};

beforeAll(async () => {
  mock = await startMockVtpass({ port: 4197 });
  const { runId } = await previewCatalogue(db, null);
  await confirmCatalogueImport(db, runId, { activateNew: true, userId: null });
});
afterAll(async () => {
  await mock?.close();
  await db.destroy();
});

async function agent(balance = 1_000_000) {
  const c = await customer({ balance });
  await db('users').where({ id: c.id }).update({ tier: 'agent' });
  return c;
}

describe('bulk purchase', () => {
  it('is for agents and resellers only', async () => {
    const c = await customer({ balance: 100_000 });
    const res = await c.c.post(`${A}/bulk/preview`, {
      category: 'airtime',
      csv: '08011111111,mtn,100',
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('RESELLER_ONLY');
  });

  it('previews airtime rows, flags bad ones, then buys the rest in the background', async () => {
    const c = await agent();
    const csv = [
      'Phone,Network,Amount',
      '08011111111,MTN,500',
      '+2348011111111,airtel,"1,000"',
      '0801,MTN,500',
      '08011111111,Vodafone,500',
      '08011111111,glo,abc',
      '08099998888,9mobile,200', // the mock fails this number: refunded
    ].join('\r\n');
    const p = await c.c.post(`${A}/bulk/preview`, {
      category: 'airtime',
      csv,
      fileName: 'staff.csv',
    });
    expect(p.status).toBe(201);
    const b = p.body.batch;
    expect(b).toMatchObject({ status: 'draft', rowsTotal: 6, rowsValid: 3, fileName: 'staff.csv' });
    expect(b.items.map((i) => i.status)).toEqual([
      'ready',
      'ready',
      'invalid',
      'invalid',
      'invalid',
      'ready',
    ]);
    expect(b.items[1]).toMatchObject({
      line: 3,
      phone: '08011111111',
      network: 'Airtel',
      amount: 100_000,
    });
    expect(b.items[2].error).toMatch(/phone number/);
    expect(b.items[3].error).toMatch(/MTN, Airtel, Glo or 9mobile/);
    expect(b.items[4].error).toMatch(/amount/);
    expect(b.total).toBe(
      b.items.filter((i) => i.status === 'ready').reduce((s, i) => s + i.total, 0),
    );
    expect(
      await db('transactions').where({
        bulk_batch_id: (await db('bulk_batches').where({ public_id: b.id }).first()).id,
      }),
    ).toHaveLength(0);

    expect((await c.c.post(`${A}/bulk/${b.id}/confirm`, { pin: '1111' })).status).toBe(400);
    const before = await balanceOf(c.id);
    const ok = await c.c.post(`${A}/bulk/${b.id}/confirm`, { pin: '2580' });
    expect(ok.status).toBe(200);
    expect(['queued', 'processing']).toContain(ok.body.batch.status);
    expect((await c.c.post(`${A}/bulk/${b.id}/confirm`, { pin: '2580' })).status).toBe(409);

    const done = await waitFor(async () => {
      const r = (await c.c.get(`${A}/bulk/${b.id}`)).body.batch;
      return r.status === 'completed' && r;
    });
    expect(done.counts).toMatchObject({ successful: 2, failed: 1, invalid: 3 });
    expect(done.items[5]).toMatchObject({
      status: 'failed',
      error: 'Failed and refunded to your wallet',
    });
    expect(done.items[0].reference).toMatch(/^TXN/);
    expect(await balanceOf(c.id)).toBe(before - done.spent);
    const txns = await db('transactions').where({ user_id: c.id, channel: 'bulk' });
    expect(txns).toHaveLength(3);
    expect((await checkLedgerIntegrity(db)).ok).toBe(true);

    // One summary notification, not one per row.
    await waitFor(() =>
      db('notifications').where({ user_id: c.id, type: 'bulk.completed' }).first(),
    );
    expect(
      await db('notifications').where({ user_id: c.id }).where('type', 'like', 'purchase%'),
    ).toHaveLength(0);

    const csvOut = await c.c.get(`${A}/bulk/${b.id}/results.csv`);
    expect(csvOut.headers['content-type']).toMatch(/text\/csv/);
    expect(csvOut.text).toContain('Failed and refunded to your wallet');
    expect((await c.c.get(`${A}/bulk`)).body.items[0].id).toBe(b.id);

    // Running the resume job again buys nothing twice.
    await resumeBatches(db);
    expect(await db('transactions').where({ user_id: c.id, channel: 'bulk' })).toHaveLength(3);
  });

  it('matches data plans by code or name', async () => {
    const c = await agent();
    const csv =
      'phone,network,plan\n08011111111,mtn,mtn-10mb-100\n08011111111,MTN,mtn 1gb - 30 days\n08011111111,mtn,nope';
    const p = await c.c.post(`${A}/bulk/preview`, { category: 'data', csv });
    const items = p.body.batch.items;
    expect(items[0]).toMatchObject({ status: 'ready' });
    expect(items[2]).toMatchObject({ status: 'invalid' });
    expect(items[2].error).toMatch(/not found/);
    const noPlanCol = await c.c.post(`${A}/bulk/preview`, {
      category: 'data',
      csv: 'phone,network\n08011111111,mtn',
    });
    expect(noPlanCol.status).toBe(422);
  });

  it('refuses batches the wallet can’t cover, and drafts can be discarded', async () => {
    const c = await agent(10_000);
    const p = await c.c.post(`${A}/bulk/preview`, {
      category: 'airtime',
      csv: '08011111111,mtn,500\n08011111111,mtn,500',
    });
    const res = await c.c.post(`${A}/bulk/${p.body.batch.id}/confirm`, { pin: '2580' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_FUNDS');
    expect((await c.c.del(`${A}/bulk/${p.body.batch.id}`)).status).toBe(200);
    expect((await c.c.get(`${A}/bulk/${p.body.batch.id}`)).status).toBe(404);

    const big = Array.from({ length: 501 }, () => '08011111111,mtn,100').join('\n');
    expect((await c.c.post(`${A}/bulk/preview`, { category: 'airtime', csv: big })).status).toBe(
      422,
    );
    const other = await agent();
    expect((await other.c.get(`${A}/bulk/${p.body.batch.id}`)).status).toBe(404);
  });

  it('can be stopped part-way', async () => {
    const c = await agent(5_000_000);
    const rows = Array.from({ length: 30 }, () => '08011111111,mtn,100').join('\n');
    const p = await c.c.post(`${A}/bulk/preview`, { category: 'airtime', csv: rows });
    await c.c.post(`${A}/bulk/${p.body.batch.id}/confirm`, { pin: '2580' });
    const stopped = await c.c.post(`${A}/bulk/${p.body.batch.id}/cancel`);
    expect(stopped.body.batch.status).toBe('cancelled');
    await new Promise((r) => setTimeout(r, 500));
    const after = (await c.c.get(`${A}/bulk/${p.body.batch.id}`)).body.batch;
    expect(after.counts.skipped).toBeGreaterThan(0);
    expect(after.counts.successful + after.counts.skipped + (after.counts.processing || 0)).toBe(
      30,
    );
  });
});
