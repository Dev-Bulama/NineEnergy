import crypto from 'node:crypto';
import { z } from 'zod';
import { normalizeNgPhone } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { audit } from '../auth/audit.js';
import { getSetting, setSetting } from '../services/settings.js';

/**
 * Chat-widget orders. The widget runs on its provider's servers, so we only learn about a
 * purchase if the provider sends it to us. The admin creates a key (shown once; only its
 * SHA-256 is stored) and gives the provider our address. Orders are matched to customers by
 * phone number, then email.
 */

const KEY = 'chatOrders.key';
const hash = (k) => crypto.createHash('sha256').update(k, 'utf8').digest('hex');

export async function keyStatus(db) {
  const k = await getSetting(db, KEY);
  return k?.hash
    ? { configured: true, hint: k.hint, createdAt: k.createdAt }
    : { configured: false };
}

export async function issueKey(db, req) {
  const before = await keyStatus(db);
  const key = `nco_${crypto.randomBytes(24).toString('base64url')}`;
  await setSetting(db, KEY, {
    hash: hash(key),
    hint: key.slice(-4),
    createdAt: new Date().toISOString(),
  });
  await audit(db, req, {
    action: before.configured ? 'chat_orders.key_rotate' : 'chat_orders.key_create',
    entityType: 'setting',
    entityId: KEY,
    before: before.configured ? { hint: before.hint } : null,
    after: { hint: key.slice(-4) },
  });
  return { key, ...(await keyStatus(db)) };
}

export async function revokeKey(db, req) {
  const before = await keyStatus(db);
  if (!before.configured) return before;
  await setSetting(db, KEY, null);
  await audit(db, req, {
    action: 'chat_orders.key_revoke',
    entityType: 'setting',
    entityId: KEY,
    before: { hint: before.hint },
  });
  return keyStatus(db);
}

/** Express middleware: X-Api-Key or Authorization: Bearer with the current key. */
export function requireChatOrdersKey({ db }) {
  return async (req, _res, next) => {
    const auth = req.get('authorization') || '';
    const given = req.get('x-api-key') || (auth.startsWith('Bearer ') ? auth.slice(7) : '');
    const k = await getSetting(db, KEY);
    const ok =
      given &&
      k?.hash &&
      crypto.timingSafeEqual(Buffer.from(hash(given), 'hex'), Buffer.from(k.hash, 'hex'));
    if (!ok)
      return next(
        new HttpError(401, 'INVALID_API_KEY', 'Send the chat orders key in the X-Api-Key header.'),
      );
    next();
  };
}

const STATUS = {
  successful: 'successful',
  success: 'successful',
  completed: 'successful',
  complete: 'successful',
  delivered: 'successful',
  paid: 'successful',
  pending: 'pending',
  processing: 'pending',
  initiated: 'pending',
  failed: 'failed',
  failure: 'failed',
  cancelled: 'failed',
  canceled: 'failed',
  refunded: 'refunded',
  reversed: 'refunded',
};

const text = (max) => z.string().trim().max(max).optional().nullable();

export const chatOrderSchema = z
  .object({
    reference: z.coerce.string().trim().min(1).max(80),
    status: z
      .string()
      .trim()
      .toLowerCase()
      .refine((s) => STATUS[s], 'Use successful, pending, failed or refunded')
      .transform((s) => STATUS[s])
      .default('successful'),
    amount: z.coerce
      .number()
      .positive('Amount must be more than 0')
      .max(10_000_000, 'Amount is too large')
      .describe('Naira, e.g. 1500 or 1500.50'),
    service: z.string().trim().min(1).max(80),
    product: text(150),
    beneficiary: z.coerce.string().trim().max(80).optional().nullable(),
    paidAt: z.coerce.date().optional().nullable(),
    customer: z
      .object({
        name: text(120),
        phone: z.coerce.string().trim().max(30).optional().nullable(),
        email: z
          .string()
          .trim()
          .toLowerCase()
          .email()
          .max(190)
          .optional()
          .nullable()
          .or(z.literal('')),
      })
      .partial()
      .optional(),
  })
  .passthrough();

/** Insert or update (same reference) an order from the provider; returns it and whether it's new. */
export async function recordChatOrder(db, body) {
  const input = chatOrderSchema.parse(body);
  const rawPhone = input.customer?.phone || null;
  const phone = rawPhone ? normalizeNgPhone(rawPhone) || rawPhone.slice(0, 20) : null;
  const email = input.customer?.email || null;
  let user = null;
  if (phone?.startsWith('+234'))
    user = await db('users').where({ phone }).whereNot({ status: 'deleted' }).first('id');
  if (!user && email)
    user = await db('users').where({ email }).whereNot({ status: 'deleted' }).first('id');
  const raw = JSON.stringify(body);
  const row = {
    user_id: user?.id || null,
    customer_name: input.customer?.name || null,
    phone,
    email,
    service: input.service,
    product: input.product || null,
    beneficiary: input.beneficiary || null,
    amount: Math.round(input.amount * 100),
    status: input.status,
    paid_at: input.paidAt || (input.status === 'successful' ? new Date() : null),
    raw:
      raw.length <= 16_000 ? raw : JSON.stringify({ truncated: true, reference: input.reference }),
    updated_at: db.fn.now(),
  };
  const existing = await db('chat_orders').where({ external_reference: input.reference }).first();
  if (existing) {
    // A status update often leaves out details sent earlier: keep those.
    for (const k of ['user_id', 'customer_name', 'phone', 'email', 'product', 'beneficiary'])
      if (row[k] == null) row[k] = existing[k];
    if (existing.paid_at && !input.paidAt) row.paid_at = existing.paid_at;
    await db('chat_orders').where({ id: existing.id }).update(row);
  } else
    await db('chat_orders').insert({
      ...row,
      public_id: crypto.randomUUID(),
      external_reference: input.reference,
    });
  const saved = await db('chat_orders').where({ external_reference: input.reference }).first();
  return { created: !existing, order: { id: saved.public_id, matched: Boolean(saved.user_id) } };
}

export async function listChatOrders(
  db,
  { q, status, matched, user, page = 1, pageSize = 25, days },
) {
  const base = db('chat_orders as o').leftJoin('users as u', 'u.id', 'o.user_id');
  if (status) base.where('o.status', status);
  if (matched === 'yes') base.whereNotNull('o.user_id');
  if (matched === 'no') base.whereNull('o.user_id');
  if (user) base.where('u.public_id', user);
  if (days) base.where('o.created_at', '>=', new Date(Date.now() - days * 86_400_000));
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const phone = normalizeNgPhone(q);
    base.where((w) => {
      w.where('o.external_reference', q)
        .orWhere('o.customer_name', 'like', like)
        .orWhere('o.email', 'like', like)
        .orWhere('o.beneficiary', q)
        .orWhere('u.customer_id', q.toUpperCase())
        .orWhereRaw("CONCAT(u.first_name, ' ', u.last_name) LIKE ?", [like]);
      if (phone) w.orWhere('o.phone', phone);
    });
  }
  const [[{ n }], [sum]] = await Promise.all([
    base.clone().count({ n: '*' }),
    base
      .clone()
      .where('o.status', 'successful')
      .select(
        db.raw('COALESCE(SUM(o.amount), 0) as total'),
        db.raw('COUNT(DISTINCT o.user_id) as customers'),
      ),
  ]);
  const rows = await base
    .orderBy('o.id', 'desc')
    .offset((page - 1) * pageSize)
    .limit(pageSize)
    .select('o.*', 'u.public_id as user_public_id', 'u.first_name', 'u.last_name', 'u.customer_id');
  return {
    total: Number(n),
    page,
    pageSize,
    summary: { successfulAmount: Number(sum.total), customers: Number(sum.customers) },
    items: rows.map((o) => ({
      id: o.public_id,
      reference: o.external_reference,
      status: o.status,
      service: o.service,
      product: o.product,
      beneficiary: o.beneficiary,
      amount: Number(o.amount),
      paidAt: o.paid_at,
      createdAt: o.created_at,
      contact: { name: o.customer_name, phone: o.phone, email: o.email },
      customer: o.user_public_id
        ? {
            id: o.user_public_id,
            name: [o.first_name, o.last_name].filter(Boolean).join(' '),
            customerId: o.customer_id,
          }
        : null,
    })),
  };
}

/** Re-run matching for orders that had no account yet (e.g. the person signed up later). */
export async function rematch(db, req) {
  const open = await db('chat_orders').whereNull('user_id').select('id', 'phone', 'email');
  let matched = 0;
  for (const o of open) {
    let u = null;
    if (o.phone?.startsWith('+234'))
      u = await db('users').where({ phone: o.phone }).whereNot({ status: 'deleted' }).first('id');
    if (!u && o.email)
      u = await db('users').where({ email: o.email }).whereNot({ status: 'deleted' }).first('id');
    if (u) {
      await db('chat_orders').where({ id: o.id }).update({ user_id: u.id });
      matched += 1;
    }
  }
  await audit(db, req, {
    action: 'chat_orders.rematch',
    entityType: 'chat_order',
    after: { checked: open.length, matched },
  });
  return { checked: open.length, matched };
}
