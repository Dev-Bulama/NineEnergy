import crypto from 'node:crypto';
import { z } from 'zod';
import { normalizeNgPhone } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { logger } from '../lib/logger.js';
import { notify } from '../notifications/index.js';
import { notifyStaff } from '../admin/workQueue.js';
import { segmentQuery } from '../admin/broadcasts.js';
import { todayInLagos } from '../content/careers.js';

/**
 * Gift vouchers: gift points sent to many customers at once, e.g. "everyone who joined in
 * 2026 gets 500 points". One staff member (vouchers.send) creates a send; a different one
 * (vouchers.approve) approves it. Approval fixes the recipients and tells each of them; each
 * customer then claims their own voucher by the claim-by date, which adds the points to their
 * gift points. Points are spent only in the gift shop, never turned into wallet money.
 */

const MAX_LIST = 5000;
const PARALLEL = 10;
const PREVIEW_LIST = 1000;
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31');

const audienceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('all') }).strict(),
  z
    .object({
      type: z.literal('joined'),
      from: ymd,
      to: ymd,
      // Customers the admin unticked in the list: everyone else who joined then gets it.
      exclude: z.array(z.uuid()).max(MAX_LIST).optional(),
    })
    .strict()
    .refine((a) => a.from <= a.to, { path: ['to'], message: 'Must be on or after the start date' }),
  z
    .object({
      type: z.literal('list'),
      // Emails or phone numbers, one per line (or separated by commas).
      contacts: z.string().trim().min(1, 'Add at least one email or phone number').max(200_000),
    })
    .strict(),
]);

export const voucherSchema = z
  .object({
    title: z.string().trim().min(2, 'Required').max(80),
    message: z.string().trim().max(500).optional().default(''),
    points: z
      .number({ error: 'Enter the points' })
      .int()
      .min(1, 'At least 1 point')
      .max(100_000, 'At most 100,000 points'),
    audience: audienceSchema,
    claimBy: ymd,
  })
  .strict();

export const rejectVoucherSchema = z
  .object({ note: z.string().trim().min(2, 'Say why').max(500) })
  .strict();

/** "2026-01-01" in Lagos → the UTC instant that day starts (Lagos is UTC+1, no DST). */
const lagosStart = (day) => new Date(`${day}T00:00:00+01:00`);
const addDays = (day, n) =>
  new Date(lagosStart(day).getTime() + n * 86_400_000 + 3_600_000).toISOString().slice(0, 10);

function splitContacts(text) {
  const emails = new Set();
  const phones = new Set();
  const invalid = [];
  for (const raw of String(text).split(/[\s,;]+/)) {
    const v = raw.trim();
    if (!v) continue;
    if (v.includes('@')) {
      if (z.email().safeParse(v.toLowerCase()).success) emails.add(v.toLowerCase());
      else invalid.push(v);
    } else {
      const p = normalizeNgPhone(v);
      if (p) phones.add(p);
      else invalid.push(v);
    }
  }
  return { emails: [...emails], phones: [...phones], invalid };
}

/** Active customers (no staff role) the audience covers, as a query on `users as u`. */
function audienceQuery(db, audience) {
  const q = segmentQuery(db, {});
  if (audience.type === 'joined') {
    q.where('u.created_at', '>=', lagosStart(audience.from)).where(
      'u.created_at',
      '<',
      lagosStart(addDays(audience.to, 1)),
    );
    if (audience.exclude?.length) q.whereNotIn('u.public_id', audience.exclude);
  }
  if (audience.type === 'list') {
    const { emails, phones } = splitContacts(audience.contacts);
    q.where((w) => {
      w.whereIn('u.email', emails.length ? emails : ['']);
      if (phones.length) w.orWhereIn('u.phone', phones);
    });
  }
  return q;
}

/** How many customers a send would reach now, and (for a pasted list) what didn't match. */
export async function previewAudience(db, audience) {
  const a = audienceSchema.parse(audience);
  const [{ n }] = await audienceQuery(db, a).count({ n: '*' });
  const out = { recipients: Number(n) };
  if (a.type === 'joined') {
    // The customers themselves, so the admin can see who and untick anyone to leave out.
    const shown = await audienceQuery(db, { ...a, exclude: [] })
      .orderBy('u.created_at')
      .limit(PREVIEW_LIST)
      .select(
        'u.public_id',
        'u.first_name',
        'u.last_name',
        'u.email',
        'u.phone',
        'u.created_at',
        'u.last_login_at',
      );
    const [{ all }] = await audienceQuery(db, { ...a, exclude: [] }).count({ all: '*' });
    out.matched = Number(all);
    out.customers = shown.map((u) => ({
      id: u.public_id,
      name: `${u.first_name} ${u.last_name}`,
      email: u.email,
      phone: u.phone,
      joinedAt: u.created_at,
      lastSignIn: u.last_login_at,
    }));
  }
  if (a.type === 'list') {
    const { emails, phones, invalid } = splitContacts(a.contacts);
    if (emails.length + phones.length > MAX_LIST)
      throw new HttpError(422, 'TOO_MANY', `Paste at most ${MAX_LIST.toLocaleString()} contacts.`, {
        fields: { 'audience.contacts': `At most ${MAX_LIST.toLocaleString()} contacts` },
      });
    const found = await audienceQuery(db, a).select('u.email', 'u.phone');
    const seen = new Set(found.flatMap((u) => [u.email, u.phone]));
    out.unmatched = [...emails, ...phones].filter((c) => !seen.has(c)).concat(invalid);
  }
  return out;
}

function describeAudience(a) {
  if (a.type === 'all') return 'All customers';
  if (a.type === 'joined')
    return `Customers who joined ${a.from} to ${a.to}${a.exclude?.length ? `, ${a.exclude.length} left out` : ''}`;
  const { emails, phones } = splitContacts(a.contacts);
  return `A list of ${emails.length + phones.length} customers`;
}

const serialize = (v, stats = {}) => {
  const audience = parseJson(v.audience, {});
  return {
    id: v.public_id,
    title: v.title,
    message: v.message,
    points: Number(v.points),
    audience:
      audience.type === 'list'
        ? { type: 'list' }
        : audience.type === 'joined'
          ? { type: 'joined', from: audience.from, to: audience.to }
          : audience,
    audienceLabel: describeAudience(audience),
    claimBy: typeof v.claim_by === 'string' ? v.claim_by.slice(0, 10) : ymdOf(v.claim_by),
    status: v.status,
    recipients: Number(v.recipients),
    claimed: Number(stats.claimed || 0),
    createdBy: v.creator_name || null,
    approvedBy: v.approver_name || null,
    approvedAt: v.approved_at,
    note: v.note,
    createdAt: v.created_at,
  };
};
const ymdOf = (d) => {
  if (!d) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const withNames = (db) =>
  db('gift_vouchers as v')
    .leftJoin('users as c', 'c.id', 'v.created_by')
    .leftJoin('users as a', 'a.id', 'v.approved_by')
    .select(
      'v.*',
      db.raw("CONCAT(c.first_name, ' ', c.last_name) as creator_name"),
      db.raw("CONCAT(a.first_name, ' ', a.last_name) as approver_name"),
    );

async function findVoucher(db, publicId) {
  const v = await withNames(db).where('v.public_id', publicId).first();
  if (!v) throw new HttpError(404, 'NOT_FOUND', 'Voucher not found.');
  return v;
}

async function claimedCount(db, id) {
  const [{ n }] = await db('gift_voucher_grants')
    .where({ voucher_id: id })
    .whereNotNull('claimed_at')
    .count({ n: '*' });
  return Number(n);
}

export async function listVouchers(db, staffId) {
  const rows = await withNames(db).orderBy('v.id', 'desc').limit(200);
  const counts = Object.fromEntries(
    (
      await db('gift_voucher_grants')
        .whereIn(
          'voucher_id',
          rows.map((r) => r.id),
        )
        .whereNotNull('claimed_at')
        .groupBy('voucher_id')
        .select('voucher_id')
        .count({ n: '*' })
    ).map((r) => [r.voucher_id, Number(r.n)]),
  );
  return {
    items: rows.map((r) => ({
      ...serialize(r, { claimed: counts[r.id] }),
      mine: Number(r.created_by) === Number(staffId),
    })),
  };
}

export async function createVoucher(db, staff, body) {
  const input = voucherSchema.parse(body);
  if (input.claimBy < todayInLagos())
    throw new HttpError(422, 'VALIDATION_ERROR', 'The claim-by date has passed.', {
      fields: { claimBy: 'Pick today or a later date' },
    });
  const { recipients } = await previewAudience(db, input.audience);
  if (!recipients)
    throw new HttpError(422, 'NO_RECIPIENTS', 'No customers match this audience.', {
      fields: { audience: 'No customers match' },
    });
  const publicId = crypto.randomUUID();
  await db('gift_vouchers').insert({
    public_id: publicId,
    title: input.title,
    message: input.message || null,
    points: input.points,
    audience: JSON.stringify(input.audience),
    claim_by: input.claimBy,
    recipients,
    created_by: staff.id,
  });
  notifyStaff(
    db,
    'vouchers.approve',
    {
      type: 'voucher.pending',
      title: 'Gift voucher waiting for approval',
      body: `${input.title}: ${input.points.toLocaleString()} points to about ${recipients.toLocaleString()} customers.`,
      link: '/admin/gift-shop?tab=vouchers',
    },
    { except: staff.id },
  );
  return serialize(await findVoucher(db, publicId));
}

/** Tell each recipient, a few at a time, after the approval has been saved. */
function tellRecipients(db, v) {
  (async () => {
    const ids = (await db('gift_voucher_grants').where({ voucher_id: v.id }).select('user_id')).map(
      (r) => r.user_id,
    );
    const sent = (userId) =>
      notify(db, userId, n).then(() =>
        db('gift_voucher_grants')
          .where({ voucher_id: v.id, user_id: userId })
          .update({ notified_at: new Date() }),
      );
    const n = {
      category: 'wallet',
      type: 'gift.voucher',
      title: `You have a gift: ${Number(v.points).toLocaleString()} gift points`,
      body: `${v.title}. ${v.message ? `${v.message} ` : ''}Claim it in the gift shop by ${formatDay(v.claim_by)}.`.slice(
        0,
        500,
      ),
      link: '/app/gift-shop',
    };
    for (let i = 0; i < ids.length; i += PARALLEL)
      await Promise.allSettled(ids.slice(i, i + PARALLEL).map(sent));
  })().catch((err) => logger.warn({ err: err.message }, 'voucher notifications failed'));
}

const formatDay = (d) =>
  new Date(`${typeof d === 'string' ? d.slice(0, 10) : ymdOf(d)}T12:00:00Z`).toLocaleDateString(
    'en-NG',
    { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' },
  );

export async function approveVoucher(db, staff, publicId) {
  const v = await findVoucher(db, publicId);
  if (v.status !== 'pending')
    throw new HttpError(409, 'NOT_PENDING', 'This voucher has already been decided.');
  if (Number(v.created_by) === Number(staff.id))
    throw new HttpError(403, 'SAME_STAFF', 'Someone else must approve a voucher you created.');
  const claimBy = typeof v.claim_by === 'string' ? v.claim_by.slice(0, 10) : ymdOf(v.claim_by);
  if (claimBy < todayInLagos())
    throw new HttpError(409, 'EXPIRED', 'Its claim-by date has passed. Reject it and send again.');
  const audience = parseJson(v.audience, {});
  const recipients = await db.transaction(async (trx) => {
    const row = await trx('gift_vouchers').where({ id: v.id }).forUpdate().first('status');
    if (row.status !== 'pending')
      throw new HttpError(409, 'NOT_PENDING', 'This voucher has already been decided.');
    const ids = (await audienceQuery(trx, audience).select('u.id')).map((r) => r.id);
    for (let i = 0; i < ids.length; i += 1000)
      await trx('gift_voucher_grants')
        .insert(ids.slice(i, i + 1000).map((user_id) => ({ voucher_id: v.id, user_id })))
        .onConflict(['voucher_id', 'user_id'])
        .ignore();
    const [{ n }] = await trx('gift_voucher_grants').where({ voucher_id: v.id }).count({ n: '*' });
    await trx('gift_vouchers')
      .where({ id: v.id })
      .update({
        status: 'approved',
        approved_by: staff.id,
        approved_at: new Date(),
        recipients: Number(n),
      });
    return Number(n);
  });
  tellRecipients(db, v);
  return { ...serialize(await findVoucher(db, publicId)), recipients };
}

export async function rejectVoucher(db, staff, publicId, body) {
  const { note } = rejectVoucherSchema.parse(body);
  const v = await findVoucher(db, publicId);
  if (v.status !== 'pending')
    throw new HttpError(409, 'NOT_PENDING', 'This voucher has already been decided.');
  const own = Number(v.created_by) === Number(staff.id);
  await db('gift_vouchers')
    .where({ id: v.id, status: 'pending' })
    .update({
      status: own ? 'cancelled' : 'rejected',
      approved_by: own ? null : staff.id,
      note,
    });
  return serialize(await findVoucher(db, publicId), { claimed: 0 });
}

export async function voucherDetail(db, publicId) {
  const v = await findVoucher(db, publicId);
  return serialize(v, { claimed: await claimedCount(db, v.id) });
}

export const recipientFilters = z.object({
  status: z.enum(['all', 'waiting', 'claimed', 'used', 'expired']).default('all'),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/**
 * Who a voucher went to and what each did: sent (notified in the app), claimed (points added)
 * and used (spent gift points in the shop since claiming). Unclaimed after the claim-by date
 * is expired.
 */
export async function voucherRecipients(db, publicId, filters, pageSize = 50) {
  const v = await findVoucher(db, publicId);
  const { status, q, page } = recipientFilters.parse(filters);
  const claimBy = typeof v.claim_by === 'string' ? v.claim_by.slice(0, 10) : ymdOf(v.claim_by);
  const expired = claimBy < todayInLagos();
  // First gift claimed after the voucher was claimed: when its points were (at least partly) used.
  const usedAt = db('gift_redemptions as r')
    .whereRaw('r.user_id = g.user_id')
    .whereRaw('r.created_at >= g.claimed_at')
    .whereNotIn('r.status', ['rejected'])
    .min('r.created_at');
  const base = db('gift_voucher_grants as g')
    .join('users as u', 'u.id', 'g.user_id')
    .where('g.voucher_id', v.id)
    .modify((qb) => {
      if (q)
        qb.where((w) =>
          w
            .where('u.email', 'like', `%${q}%`)
            .orWhere('u.first_name', 'like', `%${q}%`)
            .orWhere('u.last_name', 'like', `%${q}%`)
            .orWhere('u.phone', 'like', `%${q.replace(/\D/g, '') || q}%`),
        );
      if (status === 'waiting') qb.whereNull('g.claimed_at').whereRaw(expired ? '1=0' : '1=1');
      if (status === 'expired') qb.whereNull('g.claimed_at').whereRaw(expired ? '1=1' : '1=0');
      if (status === 'claimed') qb.whereNotNull('g.claimed_at');
      if (status === 'used')
        qb.whereNotNull('g.claimed_at').whereExists(
          db('gift_redemptions as r')
            .whereRaw('r.user_id = g.user_id')
            .whereRaw('r.created_at >= g.claimed_at')
            .whereNotIn('r.status', ['rejected'])
            .select(db.raw('1')),
        );
    });
  const [{ n }] = await base.clone().count({ n: '*' });
  const rows = await base
    .clone()
    .orderBy('g.id')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .select(
      'u.public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.phone',
      'g.created_at',
      'g.notified_at',
      'g.claimed_at',
      usedAt.as('used_at'),
    );
  const counts = await db('gift_voucher_grants as g')
    .where('g.voucher_id', v.id)
    .first(
      db.raw('COUNT(*) as total'),
      db.raw('SUM(g.notified_at IS NOT NULL) as notified'),
      db.raw('SUM(g.claimed_at IS NOT NULL) as claimed'),
      db.raw(
        `SUM(g.claimed_at IS NOT NULL AND EXISTS (SELECT 1 FROM gift_redemptions r WHERE r.user_id = g.user_id AND r.created_at >= g.claimed_at AND r.status <> 'rejected')) as used`,
      ),
    );
  return {
    voucher: serialize(v, { claimed: Number(counts.claimed || 0) }),
    summary: {
      sent: Number(counts.total || 0),
      received: Number(counts.notified || 0),
      claimed: Number(counts.claimed || 0),
      used: Number(counts.used || 0),
      expired: expired ? Number(counts.total || 0) - Number(counts.claimed || 0) : 0,
    },
    total: Number(n),
    items: rows.map((r) => ({
      userId: r.public_id,
      name: `${r.first_name} ${r.last_name}`,
      email: r.email,
      phone: r.phone,
      sentAt: r.created_at,
      receivedAt: r.notified_at,
      claimedAt: r.claimed_at,
      usedAt: r.used_at,
      status: r.used_at
        ? 'used'
        : r.claimed_at
          ? 'claimed'
          : expired
            ? 'expired'
            : r.notified_at
              ? 'received'
              : 'sending',
    })),
  };
}

// ── Customers ────────────────────────────────────────────────────────────────

/** A customer's vouchers that are still to claim (approved, not past the claim-by date). */
export async function myVouchers(db, userId) {
  const rows = await db('gift_voucher_grants as g')
    .join('gift_vouchers as v', 'v.id', 'g.voucher_id')
    .where('g.user_id', userId)
    .whereNull('g.claimed_at')
    .where('v.status', 'approved')
    .where('v.claim_by', '>=', todayInLagos())
    .orderBy('v.claim_by')
    .select('v.public_id', 'v.title', 'v.message', 'v.points', 'v.claim_by');
  return rows.map((r) => ({
    id: r.public_id,
    title: r.title,
    message: r.message,
    points: Number(r.points),
    claimBy: typeof r.claim_by === 'string' ? r.claim_by.slice(0, 10) : ymdOf(r.claim_by),
  }));
}

/** Claim one voucher: its points join the customer's gift points. Exactly once. */
export async function claimVoucher(db, userId, publicId) {
  const v = await db('gift_vouchers').where({ public_id: publicId }).first();
  const notFound = () => new HttpError(404, 'NOT_FOUND', 'Voucher not found.');
  if (!v || v.status !== 'approved') throw notFound();
  const claimBy = typeof v.claim_by === 'string' ? v.claim_by.slice(0, 10) : ymdOf(v.claim_by);
  if (claimBy < todayInLagos())
    throw new HttpError(410, 'EXPIRED', 'This voucher has expired. It had to be claimed by then.');
  return db.transaction(async (trx) => {
    const g = await trx('gift_voucher_grants')
      .where({ voucher_id: v.id, user_id: userId })
      .forUpdate()
      .first();
    if (!g) throw notFound();
    if (g.claimed_at)
      throw new HttpError(409, 'ALREADY_CLAIMED', 'You’ve already claimed this voucher.');
    await trx('gift_voucher_grants').where({ id: g.id }).update({ claimed_at: new Date() });
    await trx('gift_points').insert({
      user_id: userId,
      points: Number(v.points),
      reason: 'voucher',
      source_type: 'voucher_grant',
      source_id: g.id,
    });
    return { points: Number(v.points), title: v.title };
  });
}
