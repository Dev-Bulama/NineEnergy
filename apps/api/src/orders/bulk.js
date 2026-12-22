import crypto from 'node:crypto';
import { z } from 'zod';
import { formatNaira } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { parseCsv } from '../lib/csv.js';
import { verifyPin } from '../auth/pin.js';
import { notifyLater } from '../notifications/index.js';
import { RESELLER_TIERS } from '../reseller/keys.js';
import { buildOrder, createPurchase, toLocalPhone } from './purchase.js';

/**
 * Bulk purchase (agents and resellers): airtime or data for up to 500 numbers from one CSV.
 * Preview prices every row without buying; confirming with the PIN queues the batch, and rows
 * are bought one at a time in the background (each with its own idempotency key, so a restart
 * never buys a row twice). Row results come from the orders themselves, so a row that was
 * pending shows as delivered or refunded once its order settles.
 */

export const MAX_ROWS = 500;
const MAX_CSV = 200_000; // characters
const NETWORKS = {
  mtn: 'mtn',
  airtel: 'airtel',
  glo: 'glo',
  '9mobile': 'etisalat',
  etisalat: 'etisalat',
};
const NETWORK_LABEL = { mtn: 'MTN', airtel: 'Airtel', glo: 'Glo', etisalat: '9mobile' };
const running = new Set();

export const previewSchema = z
  .object({
    category: z.enum(['airtime', 'data']),
    fileName: z.string().trim().max(120).optional().nullable(),
    csv: z
      .string()
      .min(1, 'Choose a CSV file or paste the rows')
      .max(MAX_CSV, 'The file is too large (200 KB at most)'),
  })
  .strict();

const toKobo = (raw) => {
  const s = String(raw || '').replace(/[₦,\s]|NGN/gi, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
};

/** Header row → column indexes. Without a header: phone, network, amount (or plan). */
function columns(first, category) {
  const names = first.map((c) => c.toLowerCase().replace(/[^a-z]/g, ''));
  const find = (...keys) => names.findIndex((n) => keys.includes(n));
  if (find('phone', 'phonenumber', 'number', 'msisdn') >= 0)
    return {
      header: true,
      phone: find('phone', 'phonenumber', 'number', 'msisdn'),
      network: find('network', 'provider', 'operator'),
      amount: find('amount', 'naira', 'value'),
      plan: find('plan', 'bundle', 'variation', 'plancode', 'variationcode'),
    };
  return {
    header: false,
    phone: 0,
    network: 1,
    amount: category === 'airtime' ? 2 : -1,
    plan: category === 'data' ? 2 : -1,
  };
}

const firstMessage = (e) =>
  (e.fields && Object.values(e.fields).find(Boolean)) || e.message || 'Can’t buy this row';

async function ensureAllowed(user) {
  if (!RESELLER_TIERS.includes(user.tier))
    throw new HttpError(
      403,
      'RESELLER_ONLY',
      'Bulk purchase is for agents and resellers. Ask to upgrade in Settings › Developers.',
    );
}

/** Price every row without buying anything; saves a draft batch. */
export async function previewBulk(db, user, input) {
  await ensureAllowed(user);
  const data = previewSchema.parse(input);
  const rows = parseCsv(data.csv);
  if (!rows.length)
    throw new HttpError(422, 'VALIDATION_ERROR', 'The file has no rows', {
      fields: { csv: 'The file has no rows' },
    });
  const col = columns(rows[0], data.category);
  const body = col.header ? rows.slice(1) : rows;
  if (!body.length)
    throw new HttpError(422, 'VALIDATION_ERROR', 'The file has no rows under the header', {
      fields: { csv: 'The file has no rows under the header' },
    });
  if (body.length > MAX_ROWS)
    throw new HttpError(422, 'VALIDATION_ERROR', `Up to ${MAX_ROWS} rows per batch`, {
      fields: { csv: `Up to ${MAX_ROWS} rows per batch. Split the file.` },
    });
  if (data.category === 'data' && col.plan < 0)
    throw new HttpError(422, 'VALIDATION_ERROR', 'Add a “plan” column', {
      fields: { csv: 'Data needs a “plan” column with the plan code or name' },
    });

  const services = await db('services as s')
    .join('service_categories as c', 'c.id', 's.category_id')
    .where({ 'c.slug': data.category, 's.is_active': true, 's.upstream_missing': false })
    .select('s.id', 's.code');
  const serviceFor = (network) => {
    const key =
      NETWORKS[
        String(network || '')
          .toLowerCase()
          .replace(/\s+/g, '')
      ];
    if (!key) return null;
    const code = data.category === 'airtime' ? key : `${key}-data`;
    return services.find((s) => s.code === code) || null;
  };
  const variationsBy = new Map();
  const planFor = async (service, raw) => {
    if (!variationsBy.has(service.id))
      variationsBy.set(
        service.id,
        await db('service_variations')
          .where({ service_id: service.id, is_active: true })
          .select('code', 'name'),
      );
    const v = String(raw || '')
      .trim()
      .toLowerCase();
    return (
      variationsBy
        .get(service.id)
        .find((x) => x.code.toLowerCase() === v || x.name.toLowerCase() === v) || null
    );
  };

  const items = [];
  for (const [i, r] of body.entries()) {
    const line = i + (col.header ? 2 : 1);
    const item = {
      line,
      status: 'invalid',
      error: null,
      phone: r[col.phone] || null,
      network: (r[col.network] || '').slice(0, 20) || null,
    };
    items.push(item);
    const phone = toLocalPhone(r[col.phone]);
    if (!phone) {
      item.error = 'Enter a valid Nigerian phone number';
      continue;
    }
    item.phone = phone;
    const service = serviceFor(r[col.network]);
    if (!service) {
      item.error = 'Network must be MTN, Airtel, Glo or 9mobile';
      continue;
    }
    item.service_code = service.code;
    const order = { service: service.code, beneficiary: phone, phone };
    if (data.category === 'data') {
      const plan = await planFor(service, r[col.plan]);
      if (!plan) {
        item.error = `Plan “${String(r[col.plan] || '').slice(0, 60)}” not found for ${NETWORK_LABEL[NETWORKS[item.network.toLowerCase()]] || item.network}`;
        continue;
      }
      order.variation = plan.code;
      item.variation_code = plan.code;
      item.plan_name = plan.name.slice(0, 200);
    }
    if (col.amount >= 0 && (data.category === 'airtime' || r[col.amount])) {
      const amount = toKobo(r[col.amount]);
      if (data.category === 'airtime' && !amount) {
        item.error = 'Enter an amount in naira, e.g. 500';
        continue;
      }
      if (amount) order.amount = amount;
    }
    try {
      const built = await buildOrder(db, user, order, { verify: false });
      item.amount = built.quote.amount;
      item.total = built.quote.total;
      item.status = 'ready';
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      item.error = firstMessage(e).slice(0, 300);
    }
  }

  const valid = items.filter((x) => x.status === 'ready');
  const publicId = crypto.randomUUID();
  await db.transaction(async (trx) => {
    const [id] = await trx('bulk_batches').insert({
      public_id: publicId,
      user_id: user.id,
      category: data.category,
      file_name: data.fileName || null,
      rows_total: items.length,
      rows_valid: valid.length,
      total: valid.reduce((s, x) => s + x.total, 0),
    });
    for (let k = 0; k < items.length; k += 200)
      await trx('bulk_items').insert(
        items.slice(k, k + 200).map((x) => ({
          batch_id: id,
          line: x.line,
          phone: x.phone ? String(x.phone).slice(0, 20) : null,
          network: x.network,
          service_code: x.service_code || null,
          variation_code: x.variation_code || null,
          plan_name: x.plan_name || null,
          amount: x.amount ?? null,
          total: x.total ?? null,
          status: x.status,
          error: x.error,
        })),
      );
  });
  return getBatch(db, user.id, publicId);
}

const ITEM_STATUS = {
  successful: 'successful',
  failed: 'failed',
  reversed: 'failed',
  pending: 'pending',
  processing: 'pending',
  initiated: 'pending',
};

async function loadItems(db, batchId) {
  const rows = await db('bulk_items as i')
    .leftJoin('transactions as t', 't.id', 'i.transaction_id')
    .where('i.batch_id', batchId)
    .orderBy('i.line')
    .select('i.*', 't.status as txn_status', 't.reference', 't.total as txn_total');
  return rows.map((r) => ({
    line: r.line,
    phone: r.phone,
    network: NETWORK_LABEL[NETWORKS[String(r.network || '').toLowerCase()]] || r.network,
    plan: r.plan_name,
    amount: r.amount == null ? null : Number(r.amount),
    total: r.txn_total != null ? Number(r.txn_total) : r.total == null ? null : Number(r.total),
    status: r.txn_status ? ITEM_STATUS[r.txn_status] || 'pending' : r.status,
    error:
      r.txn_status === 'failed' || r.txn_status === 'reversed'
        ? 'Failed and refunded to your wallet'
        : r.error,
    reference: r.reference || null,
  }));
}

function summarize(items) {
  const c = {
    ready: 0,
    processing: 0,
    successful: 0,
    pending: 0,
    failed: 0,
    invalid: 0,
    skipped: 0,
  };
  for (const i of items) c[i.status] = (c[i.status] || 0) + 1;
  const spent = items
    .filter((i) => i.status === 'successful' || i.status === 'pending')
    .reduce((s, i) => s + (i.total || 0), 0);
  return { counts: c, spent };
}

const serializeBatch = (b, items) => ({
  id: b.public_id,
  category: b.category,
  fileName: b.file_name,
  status: b.status,
  rowsTotal: b.rows_total,
  rowsValid: b.rows_valid,
  total: Number(b.total),
  createdAt: b.created_at,
  confirmedAt: b.confirmed_at,
  completedAt: b.completed_at,
  ...(items ? { ...summarize(items), items } : {}),
});

export async function getBatch(db, userId, publicId) {
  const b = await db('bulk_batches')
    .where({ public_id: String(publicId).slice(0, 36), user_id: userId })
    .first();
  if (!b) throw new HttpError(404, 'NOT_FOUND', 'Batch not found.');
  return serializeBatch(b, await loadItems(db, b.id));
}

export async function listBatches(db, userId) {
  const rows = await db('bulk_batches')
    .where({ user_id: userId })
    .whereNot({ status: 'draft' })
    .orderBy('id', 'desc')
    .limit(20);
  return rows.map((b) => serializeBatch(b));
}

/** Confirm with the PIN: checks the balance covers the batch, then queues it. */
export async function confirmBatch(db, user, publicId, pin) {
  await ensureAllowed(user);
  const b = await db('bulk_batches')
    .where({ public_id: String(publicId).slice(0, 36), user_id: user.id })
    .first();
  if (!b) throw new HttpError(404, 'NOT_FOUND', 'Batch not found.');
  if (b.status !== 'draft')
    throw new HttpError(409, 'ALREADY_CONFIRMED', 'This batch has already been confirmed.');
  if (!b.rows_valid) throw new HttpError(422, 'NOTHING_TO_BUY', 'There are no valid rows to buy.');
  if (Date.now() - new Date(b.created_at).getTime() > 60 * 60_000)
    throw new HttpError(409, 'PREVIEW_EXPIRED', 'Prices may have changed. Upload the file again.');
  await verifyPin(db, user.id, pin);
  const wallet = await db('wallets').where({ user_id: user.id }).first('balance');
  const balance = Number(wallet?.balance || 0);
  if (balance < Number(b.total))
    throw new HttpError(
      409,
      'INSUFFICIENT_FUNDS',
      `This batch costs ${formatNaira(Number(b.total))} but your wallet has ${formatNaira(balance)}. Fund your wallet first.`,
    );
  const n = await db('bulk_batches')
    .where({ id: b.id, status: 'draft' })
    .update({ status: 'queued', confirmed_at: new Date(), updated_at: new Date() });
  if (!n) throw new HttpError(409, 'ALREADY_CONFIRMED', 'This batch has already been confirmed.');
  setImmediate(() =>
    processBatch(db, b.id).catch((err) =>
      logger.error({ err: err.message, batch: b.id }, 'bulk batch failed'),
    ),
  );
  return getBatch(db, user.id, b.public_id);
}

export async function discardBatch(db, userId, publicId) {
  const n = await db('bulk_batches')
    .where({ public_id: String(publicId).slice(0, 36), user_id: userId, status: 'draft' })
    .del();
  if (!n) throw new HttpError(404, 'NOT_FOUND', 'No draft batch to discard.');
}

/** Stop a running batch: rows not yet bought are skipped. Bought rows are not undone. */
export async function cancelBatch(db, userId, publicId) {
  const b = await db('bulk_batches')
    .where({ public_id: String(publicId).slice(0, 36), user_id: userId })
    .first();
  if (!b) throw new HttpError(404, 'NOT_FOUND', 'Batch not found.');
  if (!['queued', 'processing'].includes(b.status))
    throw new HttpError(409, 'NOT_RUNNING', 'This batch isn’t running.');
  await db('bulk_batches')
    .where({ id: b.id })
    .update({ status: 'cancelled', completed_at: new Date(), updated_at: new Date() });
  await db('bulk_items')
    .where({ batch_id: b.id, status: 'ready' })
    .update({ status: 'skipped', error: 'Stopped before this row' });
  return getBatch(db, userId, b.public_id);
}

/** Buy a batch's rows one at a time. Safe to call again: rows are claimed one by one. */
export async function processBatch(db, batchId) {
  if (running.has(batchId)) return;
  running.add(batchId);
  try {
    await db('bulk_batches')
      .where({ id: batchId, status: 'queued' })
      .update({ status: 'processing', updated_at: new Date() });
    for (;;) {
      const b = await db('bulk_batches').where({ id: batchId }).first();
      if (!b || b.status !== 'processing') return;
      const item = await db('bulk_items')
        .where({ batch_id: batchId, status: 'ready' })
        .orderBy('line')
        .first();
      if (!item) break;
      const claimed = await db('bulk_items')
        .where({ id: item.id, status: 'ready' })
        .update({ status: 'processing' });
      if (!claimed) continue;
      const user = await db('users').where({ id: b.user_id }).first();
      let update;
      try {
        if (!user || user.status !== 'active')
          throw new HttpError(403, 'ACCOUNT_INACTIVE', 'Account is not active');
        const t = await createPurchase(
          db,
          user,
          {
            service: item.service_code,
            beneficiary: item.phone,
            phone: item.phone,
            ...(item.variation_code ? { variation: item.variation_code } : {}),
            ...(item.variation_code ? {} : { amount: Number(item.amount) }),
          },
          {
            idempotencyKey: `bulk:${batchId}:${item.id}`,
            channel: 'bulk',
            skipPin: true,
            bulkBatchId: batchId,
          },
        );
        update = { status: ITEM_STATUS[t.status] || 'pending', transaction_id: t.id, error: null };
      } catch (e) {
        if (!(e instanceof HttpError))
          logger.error({ err: e.message, batchId, line: item.line }, 'bulk row error');
        update = {
          status: 'failed',
          error: (e instanceof HttpError ? firstMessage(e) : 'Something went wrong').slice(0, 300),
        };
      }
      await db('bulk_items').where({ id: item.id }).update(update);
      await db('bulk_batches').where({ id: batchId }).update({ updated_at: new Date() });
    }
    const done = await db('bulk_batches')
      .where({ id: batchId, status: 'processing' })
      .update({ status: 'completed', completed_at: new Date(), updated_at: new Date() });
    if (done) {
      const b = await db('bulk_batches').where({ id: batchId }).first();
      const { counts } = summarize(await loadItems(db, batchId));
      notifyLater(
        db,
        b.user_id,
        {
          category: 'transactions',
          type: 'bulk.completed',
          title: 'Bulk purchase finished',
          body: `${counts.successful} delivered, ${counts.pending} pending, ${counts.failed} failed (refunded)${counts.invalid ? `, ${counts.invalid} skipped as invalid` : ''}.`,
          link: `/app/bulk/${b.public_id}`,
        },
        { email: true },
      );
    }
  } finally {
    running.delete(batchId);
  }
}

/** Job: pick up batches left queued or interrupted (e.g. by a restart). */
export async function resumeBatches(db) {
  const stale = new Date(Date.now() - 2 * 60_000);
  const batches = await db('bulk_batches')
    .where((w) =>
      w
        .where({ status: 'queued' })
        .orWhere((x) => x.where({ status: 'processing' }).where('updated_at', '<', stale)),
    )
    .pluck('id');
  for (const id of batches) {
    if (running.has(id)) continue;
    // A row caught mid-purchase is retried with the same idempotency key, so it can't be bought twice.
    await db('bulk_items')
      .where({ batch_id: id, status: 'processing' })
      .update({ status: 'ready' });
    await processBatch(db, id);
  }
  return { resumed: batches.length };
}

/** Results report rows. */
export async function batchCsv(db, userId, publicId) {
  const b = await getBatch(db, userId, publicId);
  return {
    batch: b,
    header: [
      'Line',
      'Phone',
      'Network',
      'Plan',
      'Amount (NGN)',
      'Price (NGN)',
      'Status',
      'Reference',
      'Message',
    ],
    rows: b.items.map((i) => [
      i.line,
      i.phone,
      i.network,
      i.plan || '',
      i.amount == null ? '' : (i.amount / 100).toFixed(2),
      i.total == null ? '' : (i.total / 100).toFixed(2),
      i.status,
      i.reference || '',
      i.error || '',
    ]),
  };
}
