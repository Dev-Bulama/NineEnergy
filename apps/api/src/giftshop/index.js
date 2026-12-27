import crypto from 'node:crypto';
import { z } from 'zod';
import { normalizeNgPhone, NIGERIAN_STATES } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { getSetting } from '../services/settings.js';
import { notifyLater } from '../notifications/index.js';
import { postJournal, systemAccountId, ensureWallet, newReference } from '../wallet/ledger.js';
import { buildOrder, createPurchase } from '../orders/purchase.js';
import { saveLogo, removeLogo } from '../content/images.js';
import { notifyStaff } from '../admin/workQueue.js';
import { myVouchers } from './vouchers.js';

/**
 * Gift shop. Customers earn 1 gift point for each successful purchase (web, app and
 * scheduled; not reseller API or bulk orders, and not gifts themselves) and spend points on
 * gifts: airtime, data, or physical products such as power banks. A claim takes the points at
 * once and waits for staff. Approving an airtime or data gift credits the customer's wallet
 * from the promotions account and buys it through VTpass straight away (if VTpass then fails,
 * the purchase engine refunds the value to the wallet, so the customer keeps the gift's value).
 * Physical gifts are not delivered: customers collect them at the office. Staff mark a claim
 * ready to collect (stored as 'shipped'), then collected (stored as 'delivered'). Refusing a
 * claim gives the points back.
 */

const EARN_CHANNELS = ['web', 'ios', 'android', 'schedule'];

export async function giftShopSettings(db) {
  return {
    enabled: true,
    pickupAddress: '',
    pickupHours: '',
    ...((await getSetting(db, 'giftShop')) || {}),
  };
}

/** Where physical gifts are collected: the gift shop's pickup address, else the contact one. */
export async function pickupPlace(db) {
  const cfg = await giftShopSettings(db);
  const contact = (await getSetting(db, 'site.contact')) || {};
  return {
    address: cfg.pickupAddress || contact.address || '',
    hours: cfg.pickupHours || '',
  };
}

export async function pointsBalance(db, userId) {
  const [{ n }] = await db('gift_points').where({ user_id: userId }).sum({ n: 'points' });
  return Number(n || 0);
}

/** After a successful purchase. Idempotent per transaction. */
export async function awardGiftPoint(db, transactionId) {
  const t = await db('transactions')
    .where({ id: transactionId })
    .first('id', 'user_id', 'status', 'channel');
  if (!t || t.status !== 'successful' || !EARN_CHANNELS.includes(t.channel)) return 0;
  if (!(await giftShopSettings(db)).enabled) return 0;
  await db('gift_points')
    .insert({
      user_id: t.user_id,
      points: 1,
      reason: 'purchase',
      source_type: 'transaction',
      source_id: t.id,
    })
    .onConflict(['source_type', 'source_id', 'reason'])
    .ignore();
  return 1;
}

/** A purchase the provider reversed loses its point (inside the reversal's transaction). */
export async function reverseGiftPoint(trx, t) {
  const earned = await trx('gift_points')
    .where({ source_type: 'transaction', source_id: t.id, reason: 'purchase' })
    .first('user_id', 'points');
  if (!earned) return;
  await trx('gift_points')
    .insert({
      user_id: earned.user_id,
      points: -earned.points,
      reason: 'purchase_reversed',
      source_type: 'transaction',
      source_id: t.id,
    })
    .onConflict(['source_type', 'source_id', 'reason'])
    .ignore();
}

// ── Items ────────────────────────────────────────────────────────────────────

const media = (p) => (p ? `/media/${p}` : null);

const serializeItem = (r, { admin = false } = {}) => ({
  id: r.public_id,
  name: r.name,
  description: r.description,
  kind: r.kind,
  points: Number(r.points),
  image: media(r.image_path),
  inStock: r.stock === null || Number(r.stock) > 0,
  ...(admin
    ? {
        stock: r.stock === null ? null : Number(r.stock),
        serviceCode: r.service_code,
        variationCode: r.variation_code,
        amount: r.amount === null ? null : Number(r.amount),
        isActive: Boolean(r.is_active),
        sort: Number(r.sort),
      }
    : {}),
});

export async function listItems(db, { admin = false } = {}) {
  const rows = await db('gift_items')
    .modify((q) => !admin && q.where({ is_active: true }))
    .orderBy('sort')
    .orderBy('points')
    .orderBy('id');
  return rows.map((r) => serializeItem(r, { admin }));
}

export const itemSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter a name').max(120),
    description: z.string().trim().max(500).optional().or(z.literal('')),
    kind: z.enum(['airtime', 'data', 'physical']),
    points: z.coerce.number().int().min(1, 'At least 1 point').max(100_000),
    serviceCode: z.string().trim().max(60).optional().or(z.literal('')),
    variationCode: z.string().trim().max(120).optional().or(z.literal('')),
    amount: z.coerce.number().int().min(5000).max(5_000_000).optional().nullable(), // kobo
    stock: z.coerce.number().int().min(0).max(1_000_000).optional().nullable(),
    isActive: z.boolean().default(true),
    image: z.string().max(3_000_000).optional(), // base64; new image only
  })
  .superRefine((v, ctx) => {
    const need = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.kind !== 'physical' && !v.serviceCode) need('serviceCode', 'Choose the network');
    if (v.kind === 'airtime' && !v.amount) need('amount', 'Enter the airtime amount');
    if (v.kind === 'data' && !v.variationCode) need('variationCode', 'Choose the data plan');
  });

/** Check that an airtime or data gift points at a live service (and plan). */
async function checkDelivery(db, input) {
  if (input.kind === 'physical') return;
  const svc = await db('services as s')
    .join('service_categories as c', 'c.id', 's.category_id')
    .where('s.code', input.serviceCode)
    .first('s.id', 's.is_active', 'c.slug');
  const want = input.kind === 'airtime' ? 'airtime' : 'data';
  if (!svc || svc.slug !== want)
    throw new HttpError(422, 'VALIDATION_ERROR', `Choose a ${want} network.`, {
      fields: { serviceCode: `Choose a ${want} network` },
    });
  if (input.kind === 'data') {
    const v = await db('service_variations')
      .where({ service_id: svc.id, code: input.variationCode })
      .first('id');
    if (!v)
      throw new HttpError(422, 'VALIDATION_ERROR', 'Choose a data plan from the list.', {
        fields: { variationCode: 'Choose a data plan from the list' },
      });
  }
}

const itemRow = (input) => ({
  name: input.name,
  description: input.description || null,
  kind: input.kind,
  points: input.points,
  service_code: input.kind === 'physical' ? null : input.serviceCode,
  variation_code: input.kind === 'data' ? input.variationCode : null,
  amount: input.kind === 'airtime' ? input.amount : null,
  stock: input.kind === 'physical' ? (input.stock ?? null) : null,
  is_active: input.isActive,
});

async function findItem(db, publicId) {
  const row = await db('gift_items').where({ public_id: publicId }).first();
  if (!row) throw new HttpError(404, 'NOT_FOUND', 'Gift not found.');
  return row;
}

export async function createItem(db, body) {
  const input = itemSchema.parse(body);
  await checkDelivery(db, input);
  const imagePath = input.image ? await saveLogo(input.image, 'gifts') : null;
  const [{ max }] = await db('gift_items').max({ max: 'sort' });
  const publicId = crypto.randomUUID();
  await db('gift_items').insert({
    ...itemRow(input),
    public_id: publicId,
    image_path: imagePath,
    sort: Number(max || 0) + 10,
  });
  return serializeItem(await findItem(db, publicId), { admin: true });
}

export async function updateItem(db, publicId, body) {
  const before = await findItem(db, publicId);
  const input = itemSchema.parse(body);
  await checkDelivery(db, input);
  const imagePath = input.image ? await saveLogo(input.image, 'gifts') : before.image_path;
  await db('gift_items')
    .where({ id: before.id })
    .update({ ...itemRow(input), image_path: imagePath, updated_at: db.fn.now() });
  if (imagePath !== before.image_path) await removeLogo(before.image_path);
  return {
    before: serializeItem(before, { admin: true }),
    after: serializeItem(await findItem(db, publicId), { admin: true }),
  };
}

export async function deleteItem(db, publicId) {
  const item = await findItem(db, publicId);
  if (await db('gift_redemptions').where({ gift_item_id: item.id }).first('id'))
    throw new HttpError(
      409,
      'HAS_REDEMPTIONS',
      'Customers have claimed this gift, so it can’t be deleted. Switch it off instead.',
    );
  await db('gift_items').where({ id: item.id }).del();
  await removeLogo(item.image_path);
  return serializeItem(item, { admin: true });
}

// ── Claims ───────────────────────────────────────────────────────────────────

const serializeRedemption = (r, { admin = false } = {}) => ({
  reference: r.reference,
  item: r.item_name,
  kind: r.kind,
  points: Number(r.points),
  phone: r.phone,
  recipientName: r.recipient_name,
  address: r.address,
  state: r.state,
  status: r.status,
  note: r.note,
  transaction: r.txn_reference || null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  ...(admin
    ? {
        customer: {
          id: r.user_public_id,
          name: `${r.first_name} ${r.last_name}`,
          email: r.email,
        },
      }
    : {}),
});

const redemptionQuery = (db) =>
  db('gift_redemptions as g')
    .leftJoin('transactions as t', 't.id', 'g.transaction_id')
    .select('g.*', 't.reference as txn_reference');

export async function myGiftShop(db, userId) {
  const cfg = await giftShopSettings(db);
  const [{ n: earned }] = await db('gift_points')
    .where({ user_id: userId, reason: 'purchase' })
    .count({ n: '*' });
  return {
    enabled: Boolean(cfg.enabled),
    balance: await pointsBalance(db, userId),
    purchasesCounted: Number(earned),
    items: cfg.enabled ? await listItems(db) : [],
    vouchers: cfg.enabled ? await myVouchers(db, userId) : [],
    pickup: await pickupPlace(db),
    redemptions: (
      await redemptionQuery(db)
        .where('g.user_id', userId)
        .orderBy('g.created_at', 'desc')
        .orderBy('g.id', 'desc')
        .limit(50)
    ).map((r) => serializeRedemption(r)),
  };
}

/** The public catalogue: anyone can look; signing in is needed to earn points and claim. */
export async function publicCatalogue(db) {
  const cfg = await giftShopSettings(db);
  return {
    enabled: Boolean(cfg.enabled),
    items: cfg.enabled ? await listItems(db) : [],
    pickup: await pickupPlace(db),
  };
}

export const redeemSchema = z.object({
  item: z.uuid(),
  phone: z
    .string()
    .trim()
    .transform((v, ctx) => {
      const n = normalizeNgPhone(v);
      if (!n) {
        ctx.addIssue({ code: 'custom', message: 'Enter a valid Nigerian phone number' });
        return z.NEVER;
      }
      return `0${n.slice(4)}`;
    }),
  recipientName: z.string().trim().max(120).optional().or(z.literal('')),
  address: z.string().trim().max(500).optional().or(z.literal('')),
  state: z.enum(NIGERIAN_STATES).optional().or(z.literal('')),
});

/** A customer claims a gift: the points leave at once; staff approve and deliver. */
export async function redeem(db, user, body) {
  const input = redeemSchema.parse(body);
  if (!(await giftShopSettings(db)).enabled)
    throw new HttpError(404, 'GIFT_SHOP_OFF', 'The gift shop is closed right now.');
  const reference = newReference('GFT');
  await db.transaction(async (trx) => {
    await trx('users').where({ id: user.id }).forUpdate().first('id');
    const item = await trx('gift_items')
      .where({ public_id: input.item, is_active: true })
      .forUpdate()
      .first();
    if (!item) throw new HttpError(404, 'NOT_FOUND', 'That gift isn’t available any more.');
    if (item.kind === 'physical') {
      // Collected at the office: no delivery details.
      if (item.stock !== null && Number(item.stock) < 1)
        throw new HttpError(409, 'OUT_OF_STOCK', 'Sorry, that gift is out of stock.');
    }
    const [{ n }] = await trx('gift_points').where({ user_id: user.id }).sum({ n: 'points' });
    const balance = Number(n || 0);
    if (balance < item.points)
      throw new HttpError(
        422,
        'NOT_ENOUGH_POINTS',
        `You need ${item.points - balance} more point${item.points - balance === 1 ? '' : 's'} for this gift.`,
      );
    if (item.stock !== null) await trx('gift_items').where({ id: item.id }).decrement('stock', 1);
    const [id] = await trx('gift_redemptions').insert({
      reference,
      user_id: user.id,
      gift_item_id: item.id,
      item_name: item.name,
      kind: item.kind,
      points: item.points,
      phone: input.phone,
    });
    await trx('gift_points').insert({
      user_id: user.id,
      points: -item.points,
      reason: 'redeem',
      source_type: 'redemption',
      source_id: id,
    });
  });
  notifyStaff(db, 'giftshop.manage', {
    type: 'staff.gift_claim',
    title: 'New gift claim',
    body: `${user.first_name} ${user.last_name} claimed a gift (${reference}).`,
    link: '/admin/gift-shop',
  });
  return serializeRedemption(await redemptionQuery(db).where('g.reference', reference).first());
}

export const adminFilters = z.object({
  status: z
    .enum(['pending', 'processing', 'shipped', 'delivered', 'rejected', 'failed', 'open', 'all'])
    .default('open'),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

const OPEN = ['pending', 'processing', 'shipped'];

export async function listRedemptions(db, { status, q, page }, pageSize = 25) {
  const base = db('gift_redemptions as g')
    .join('users as u', 'u.id', 'g.user_id')
    .modify((x) =>
      status === 'open'
        ? x.whereIn('g.status', OPEN)
        : status !== 'all' && x.where('g.status', status),
    )
    .modify(
      (x) =>
        q &&
        x.where((w) =>
          w
            .where('g.reference', q.toUpperCase())
            .orWhere('u.email', 'like', `%${q.toLowerCase()}%`)
            .orWhere('g.item_name', 'like', `%${q}%`)
            .orWhereRaw("CONCAT(u.first_name, ' ', u.last_name) LIKE ?", [`%${q}%`]),
        ),
    );
  const [{ total }] = await base.clone().count({ total: '*' });
  const rows = await base
    .clone()
    .leftJoin('transactions as t', 't.id', 'g.transaction_id')
    .orderBy('g.created_at', status === 'open' || status === 'pending' ? 'asc' : 'desc')
    .orderBy('g.id')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .select(
      'g.*',
      't.reference as txn_reference',
      'u.public_id as user_public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
    );
  const counts = Object.fromEntries(
    (await db('gift_redemptions').groupBy('status').select('status').count({ n: '*' })).map((r) => [
      r.status,
      Number(r.n),
    ]),
  );
  return {
    total: Number(total),
    page,
    pageSize,
    counts,
    items: rows.map((r) => serializeRedemption(r, { admin: true })),
  };
}

async function claim(db, reference) {
  const r = await db('gift_redemptions').where({ reference }).first();
  if (!r) throw new HttpError(404, 'NOT_FOUND', 'Claim not found.');
  return r;
}

const MESSAGES = {
  delivered: (r) =>
    r.kind === 'physical'
      ? ['You collected your gift', `Enjoy your ${r.item_name}!`]
      : [`Your gift is on its way: ${r.item_name}`, `We’ve sent ${r.item_name} to ${r.phone}.`],
  processing: (r) => ['Your gift is being sent', `We’re sending ${r.item_name} to ${r.phone}.`],
  shipped: (r, place) => [
    'Your gift is ready to collect',
    `Collect ${r.item_name} at our office${place.address ? `: ${place.address}` : ''}${place.hours ? ` (${place.hours})` : ''}. Show reference ${r.reference}.`,
  ],
  rejected: (r) => [
    'Your gift claim was declined',
    `We couldn’t fulfil ${r.item_name}. Your ${r.points} points are back.`,
  ],
  failed: (r) => [
    'We couldn’t send your gift',
    `${r.item_name} couldn’t be delivered, so its value is in your wallet.`,
  ],
};

function tell(db, r, status, note) {
  (async () => {
    const [title, body] = MESSAGES[status](r, status === 'shipped' ? await pickupPlace(db) : {});
    // Wallet: it is about the customer's own claim (pushed by default), not an offer.
    notifyLater(db, r.user_id, {
      category: 'wallet',
      type: `gift.${status}`,
      title,
      body: (note && status === 'rejected' ? `${body} ${note}` : body).slice(0, 500),
      link: '/app/gift-shop',
    });
  })().catch(() => {});
}

const reload = (db, id) =>
  redemptionQuery(db)
    .join('users as u', 'u.id', 'g.user_id')
    .where('g.id', id)
    .select('u.public_id as user_public_id', 'u.first_name', 'u.last_name', 'u.email')
    .first()
    .then((r) => serializeRedemption(r, { admin: true }));

/** Staff approve an airtime or data gift: credit the wallet from promotions, then buy it. */
export async function sendGift(db, reference, staffId) {
  const r = await claim(db, reference);
  if (r.kind === 'physical')
    throw new HttpError(409, 'WRONG_KIND', 'Physical gifts are collected at the office, not sent.');
  const item = await db('gift_items').where({ id: r.gift_item_id }).first();
  const claimed = await db('gift_redemptions').where({ id: r.id, status: 'pending' }).update({
    status: 'processing',
    reviewed_by: staffId,
    reviewed_at: db.fn.now(),
    updated_at: db.fn.now(),
  });
  if (!claimed) throw new HttpError(409, 'ALREADY_HANDLED', 'This claim has already been handled.');
  const user = await db('users').where({ id: r.user_id }).first();
  const input = {
    service: item.service_code,
    beneficiary: r.phone,
    phone: r.phone,
    ...(r.kind === 'airtime'
      ? { amount: Number(item.amount) }
      : { variation: item.variation_code }),
  };
  let order;
  try {
    order = await buildOrder(db, user, input, { verify: false });
  } catch (err) {
    await db('gift_redemptions')
      .where({ id: r.id })
      .update({ status: 'pending', updated_at: db.fn.now() });
    throw err;
  }
  const total = order.quote.total;
  const wallet = await ensureWallet(db, user.id);
  await db.transaction(async (trx) =>
    postJournal(trx, {
      type: 'gift',
      description: `Gift: ${r.item_name}`,
      sourceType: 'gift_redemption',
      sourceId: r.id,
      createdBy: staffId,
      lines: [
        { accountId: wallet.account_id, amount: total },
        { accountId: await systemAccountId(trx, 'promotions'), amount: -total },
      ],
    }),
  );
  let txn;
  try {
    txn = await createPurchase(db, user, input, {
      idempotencyKey: `gift-${r.id}`,
      channel: 'gift',
      skipPin: true,
    });
  } catch (err) {
    // Nothing was bought: take the credit back and leave the claim pending.
    try {
      await db.transaction(async (trx) =>
        postJournal(trx, {
          type: 'gift_reversal',
          description: `Gift not sent: ${r.item_name}`,
          sourceType: 'gift_redemption',
          sourceId: r.id,
          createdBy: staffId,
          lines: [
            { accountId: wallet.account_id, amount: -total },
            { accountId: await systemAccountId(trx, 'promotions'), amount: total },
          ],
        }),
      );
    } catch (reverseErr) {
      // The credit couldn't be taken back (already spent): the customer keeps the value.
      logger.error({ err: reverseErr.message, ref: r.reference }, 'gift credit not reversed');
      await db('gift_redemptions').where({ id: r.id }).update({
        status: 'failed',
        note: 'Gift value left in the wallet.',
        updated_at: db.fn.now(),
      });
      tell(db, r, 'failed');
      throw err;
    }
    await db('gift_redemptions')
      .where({ id: r.id })
      .update({ status: 'pending', updated_at: db.fn.now() });
    logger.warn({ err: err.message, ref: r.reference }, 'gift purchase failed to start');
    throw err;
  }
  const status =
    txn.status === 'successful'
      ? 'delivered'
      : ['failed', 'reversed'].includes(txn.status)
        ? 'failed'
        : 'processing';
  await db('gift_redemptions')
    .where({ id: r.id })
    .update({ status, transaction_id: txn.id, updated_at: db.fn.now() });
  tell(db, r, status);
  return reload(db, r.id);
}

/** A gift purchase that was pending settles: mirror it on the claim. */
export async function settleGiftTransaction(db, transactionId) {
  const r = await db('gift_redemptions')
    .where({ transaction_id: transactionId, status: 'processing' })
    .first();
  if (!r) return;
  const t = await db('transactions').where({ id: transactionId }).first('status');
  const status =
    t.status === 'successful'
      ? 'delivered'
      : ['failed', 'reversed'].includes(t.status)
        ? 'failed'
        : null;
  if (!status) return;
  const n = await db('gift_redemptions')
    .where({ id: r.id, status: 'processing' })
    .update({ status, updated_at: db.fn.now() });
  if (n) tell(db, r, status);
}

export const progressSchema = z.object({
  status: z.enum(['shipped', 'delivered']),
  note: z.string().trim().max(500).optional().or(z.literal('')),
});

/** Physical gifts: pending → ready to collect ('shipped') → collected ('delivered'). */
export async function progressPhysical(db, reference, body, staffId) {
  const { status, note } = progressSchema.parse(body);
  const r = await claim(db, reference);
  if (r.kind !== 'physical')
    throw new HttpError(409, 'WRONG_KIND', 'Airtime and data gifts are sent, not collected.');
  const from = status === 'shipped' ? ['pending'] : ['pending', 'shipped'];
  const n = await db('gift_redemptions')
    .where({ id: r.id })
    .whereIn('status', from)
    .update({
      status,
      note: note || r.note,
      reviewed_by: staffId,
      reviewed_at: db.fn.now(),
      updated_at: db.fn.now(),
    });
  if (!n) throw new HttpError(409, 'ALREADY_HANDLED', 'This claim has already moved on.');
  tell(db, r, status);
  return reload(db, r.id);
}

export const rejectSchema = z.object({
  note: z.string().trim().min(3, 'Tell the customer why').max(500),
});

/** Refuse a claim: the points come back (and the item goes back in stock). */
export async function rejectClaim(db, reference, body, staffId) {
  const { note } = rejectSchema.parse(body);
  const r = await claim(db, reference);
  await db.transaction(async (trx) => {
    const n = await trx('gift_redemptions')
      .where({ id: r.id })
      .whereIn('status', ['pending', 'shipped'])
      .update({
        status: 'rejected',
        note,
        reviewed_by: staffId,
        reviewed_at: trx.fn.now(),
        updated_at: trx.fn.now(),
      });
    if (!n) throw new HttpError(409, 'ALREADY_HANDLED', 'This claim can’t be declined now.');
    await trx('gift_points').insert({
      user_id: r.user_id,
      points: r.points,
      reason: 'refund',
      source_type: 'redemption',
      source_id: r.id,
    });
    const item = await trx('gift_items').where({ id: r.gift_item_id }).first('stock');
    if (item && item.stock !== null)
      await trx('gift_items').where({ id: r.gift_item_id }).increment('stock', 1);
  });
  tell(db, r, 'rejected', note);
  return reload(db, r.id);
}
