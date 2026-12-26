import crypto from 'node:crypto';
import { z } from 'zod';
import { marketerApplySchema } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { newReferralCode } from '../auth/users.js';
import { getSetting } from '../services/settings.js';
import { notifyLater } from '../notifications/index.js';

/**
 * Marketers sign customers up with their marketer code. Only customers who have made purchases
 * (Admin › Settings › Marketers) can join, from their own account; they keep their customer
 * account and gain the `marketer` role. Customers signed up with a marketer's code get
 * `users.marketer_id`; that is what Admin › Marketers reads ("who brought whom, and when").
 * Tracking only: no commission is paid here. A marketer's personal referral code stays an
 * ordinary customer referral.
 */

/** Marketer codes start with MK so they read differently from customer referral codes. */
export async function newMarketerCode(db) {
  for (let i = 0; i < 10; i++) {
    const code = `MK${newReferralCode(6)}`;
    const taken =
      (await db('marketers').where({ code }).first('id')) ||
      (await db('users').where({ referral_code: code }).first('id'));
    if (!taken) return code;
  }
  throw new Error('Could not allocate a marketer code');
}

export async function isMarketer(db, userId) {
  return Boolean(await db('marketers').where({ user_id: userId }).first('id'));
}

const invalid = () =>
  new HttpError(422, 'INVALID_REFERRAL', 'That referral code isn’t valid.', {
    fields: { referralCode: 'That referral code isn’t valid' },
  });

/**
 * The code typed at sign-up: a marketer code is recorded as the marketer who brought the
 * customer; a customer's referral code is an ordinary referral. Unknown, suspended or inactive codes are refused.
 * @returns {Promise<{referredBy:number|null, marketerId:number|null}>}
 */
export async function resolveSignupCode(db, code) {
  if (!code) return { referredBy: null, marketerId: null };
  const m = await db('marketers as m')
    .join('users as u', 'u.id', 'm.user_id')
    .where('m.code', code)
    .first('m.id', 'm.status', 'u.status as user_status');
  if (m) {
    if (m.status !== 'active' || m.user_status !== 'active') throw invalid();
    return { referredBy: null, marketerId: m.id };
  }
  const ref = await db('users').where({ referral_code: code, status: 'active' }).first('id');
  if (!ref) throw invalid();
  return { referredBy: ref.id, marketerId: null };
}

export async function createMarketer(db, userId, { state = null } = {}) {
  const code = await newMarketerCode(db);
  await db('marketers').insert({
    public_id: crypto.randomUUID(),
    user_id: userId,
    code,
    state,
  });
  return db('marketers').where({ user_id: userId }).first();
}

export async function marketerSettings(db) {
  return { enabled: true, minPurchases: 1, ...((await getSetting(db, 'marketers')) || {}) };
}

const deliveredCount = async (db, userId) => {
  const [{ n }] = await db('transactions')
    .where({ user_id: userId, status: 'successful' })
    .count({ n: '*' });
  return Number(n);
};

/** Can this customer join? */
export async function eligibility(db, userId) {
  const cfg = await marketerSettings(db);
  const purchases = await deliveredCount(db, userId);
  return {
    enabled: Boolean(cfg.enabled),
    minPurchases: Number(cfg.minPurchases),
    purchases,
    eligible: Boolean(cfg.enabled) && purchases >= Number(cfg.minPurchases),
  };
}

/** A customer who has made purchases becomes a marketer and gets a marketer code. */
export async function joinAsMarketer(db, user, input) {
  const { state } = marketerApplySchema.parse(input);
  if (await db('marketers').where({ user_id: user.id }).first('id'))
    throw new HttpError(409, 'ALREADY_MARKETER', 'You’re already a marketer.');
  const e = await eligibility(db, user.id);
  if (!e.enabled) throw new HttpError(404, 'MARKETERS_OFF', 'The marketer programme isn’t open.');
  if (!e.eligible) {
    const left = e.minPurchases - e.purchases;
    throw new HttpError(
      422,
      'NOT_ELIGIBLE',
      `Make ${left} more successful purchase${left === 1 ? '' : 's'} to become a marketer.`,
    );
  }
  const m = await createMarketer(db, user.id, { state });
  const role = await db('roles').where({ name: 'marketer' }).first('id');
  if (role)
    await db('user_roles')
      .insert({ user_id: user.id, role_id: role.id })
      .onConflict(['user_id', 'role_id'])
      .ignore();
  notifyLater(db, user.id, {
    category: 'promotions',
    type: 'marketer.joined',
    title: 'You’re now a marketer',
    body: `Your marketer code is ${m.code}. Customers who sign up with it are counted as yours.`,
    link: '/app/marketer',
  });
  return m;
}

const startOf = (unit) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (unit === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (unit === 'month') d.setDate(1);
  return d;
};

async function counts(db, marketerId) {
  const n = async (since) => {
    const [{ c }] = await db('users')
      .where({ marketer_id: marketerId })
      .modify((q) => since && q.where('created_at', '>=', since))
      .count({ c: '*' });
    return Number(c);
  };
  const [{ c: active }] = await db('users as u')
    .where('u.marketer_id', marketerId)
    .whereExists((q) =>
      q
        .select(db.raw(1))
        .from('transactions as t')
        .whereRaw('t.user_id = u.id')
        .where('t.status', 'successful'),
    )
    .count({ c: '*' });
  const total = await n(null);
  return {
    total,
    // "Active": has made at least one successful purchase; "pending": not yet.
    active: Number(active),
    pending: total - Number(active),
    today: await n(startOf('day')),
    thisWeek: await n(startOf('week')),
    thisMonth: await n(startOf('month')),
  };
}

const purchasesSub = (db) =>
  db('transactions')
    .whereRaw('transactions.user_id = u.id')
    .where('status', 'successful')
    .count('*')
    .as('purchases');

/** The marketer's own page: their code, numbers, and who signed up (names shortened). */
export async function marketerDashboard(db, userId, { page = 1, pageSize = 25 } = {}) {
  const m = await db('marketers').where({ user_id: userId }).first();
  if (!m) return { isMarketer: false, ...(await eligibility(db, userId)) };
  const rows = await db('users as u')
    .where('u.marketer_id', m.id)
    .orderBy('u.created_at', 'desc')
    .orderBy('u.id', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .select(
      'u.first_name',
      'u.last_name',
      'u.created_at',
      'u.email_verified_at',
      'u.phone_verified_at',
      purchasesSub(db),
    );
  return {
    isMarketer: true,
    code: m.code,
    status: m.status,
    state: m.state,
    joinedAt: m.created_at,
    counts: await counts(db, m.id),
    page,
    pageSize,
    items: rows.map((r) => ({
      name: `${r.first_name} ${String(r.last_name || '').slice(0, 1)}.`.trim(),
      joinedAt: r.created_at,
      verified: Boolean(r.email_verified_at || r.phone_verified_at),
      hasPurchased: Number(r.purchases) > 0,
    })),
  };
}

// ── Admin ────────────────────────────────────────────────────────────────────

export const listFilters = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(['active', 'suspended', 'all']).default('all'),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
});

const inRange = (q, col, { from, to }) => {
  if (from) q.where(col, '>=', from);
  if (to) q.where(col, '<', new Date(to.getTime() + 864e5)); // "to" includes that whole day
};

export async function listMarketers(db, { q, status, from, to, page }, pageSize = 25) {
  const signups = db('users as c')
    .whereRaw('c.marketer_id = m.id')
    .modify((x) => inRange(x, 'c.created_at', { from, to }))
    .count('*')
    .as('signups');
  const last = db('users as c')
    .whereRaw('c.marketer_id = m.id')
    .max('c.created_at')
    .as('last_signup_at');
  const base = db('marketers as m')
    .join('users as u', 'u.id', 'm.user_id')
    .modify((x) => status !== 'all' && x.where('m.status', status))
    .modify(
      (x) =>
        q &&
        x.where((w) =>
          w
            .where('m.code', q.toUpperCase())
            .orWhere('u.email', 'like', `%${q.toLowerCase()}%`)
            .modify(
              (x) =>
                /^[+\d\s-]{4,}$/.test(q) &&
                x.orWhere('u.phone', 'like', `%${q.replace(/\D/g, '').replace(/^0/, '')}%`),
            )
            .orWhereRaw("CONCAT(u.first_name, ' ', u.last_name) LIKE ?", [`%${q}%`]),
        ),
    );
  const [{ total }] = await base.clone().count({ total: '*' });
  const rows = await base
    .clone()
    .orderBy('signups', 'desc')
    .orderBy('m.created_at', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .select(
      'm.public_id',
      'm.code',
      'm.status',
      'm.state',
      'm.created_at',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.phone',
      signups,
      last,
    );
  const [{ n: all }] = await db('users')
    .whereNotNull('marketer_id')
    .modify((x) => inRange(x, 'created_at', { from, to }))
    .count({ n: '*' });
  return {
    total: Number(total),
    signupsInRange: Number(all),
    page,
    pageSize,
    items: rows.map((r) => ({
      id: r.public_id,
      code: r.code,
      status: r.status,
      state: r.state,
      name: `${r.first_name} ${r.last_name}`,
      email: r.email,
      phone: r.phone,
      joinedAt: r.created_at,
      signups: Number(r.signups),
      lastSignupAt: r.last_signup_at || null,
    })),
  };
}

async function findMarketer(db, publicId) {
  const m = await db('marketers as m')
    .join('users as u', 'u.id', 'm.user_id')
    .where('m.public_id', publicId)
    .first(
      'm.*',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.phone',
      'u.public_id as user_public_id',
    );
  if (!m) throw new HttpError(404, 'NOT_FOUND', 'Marketer not found.');
  return m;
}

const signupRows = (db, marketerId, range) =>
  db('users as u')
    .where('u.marketer_id', marketerId)
    .modify((x) => inRange(x, 'u.created_at', range))
    .orderBy('u.created_at', 'desc')
    .orderBy('u.id', 'desc')
    .select(
      'u.public_id',
      'u.customer_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.phone',
      'u.status',
      'u.created_at',
      'u.email_verified_at',
      'u.phone_verified_at',
      purchasesSub(db),
      db('transactions')
        .whereRaw('transactions.user_id = u.id')
        .where('status', 'successful')
        .sum('total')
        .as('spent'),
      db('wallets').whereRaw('wallets.user_id = u.id').select('balance').as('balance'),
    );

const signupOut = (r) => ({
  id: r.public_id,
  customerId: r.customer_id,
  name: `${r.first_name} ${r.last_name}`,
  email: r.email,
  phone: r.phone,
  status: r.status,
  joinedAt: r.created_at,
  verified: Boolean(r.email_verified_at || r.phone_verified_at),
  purchases: Number(r.purchases),
  spent: Number(r.spent || 0),
  walletBalance: Number(r.balance || 0),
  active: Number(r.purchases) > 0,
});

export async function marketerDetail(db, publicId, { from, to, page = 1 } = {}, pageSize = 50) {
  const m = await findMarketer(db, publicId);
  const [{ total }] = await db('users')
    .where({ marketer_id: m.id })
    .modify((x) => inRange(x, 'created_at', { from, to }))
    .count({ total: '*' });
  const rows = await signupRows(db, m.id, { from, to })
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    id: m.public_id,
    userId: m.user_public_id,
    code: m.code,
    status: m.status,
    state: m.state,
    note: m.note,
    name: `${m.first_name} ${m.last_name}`,
    email: m.email,
    phone: m.phone,
    joinedAt: m.created_at,
    counts: await counts(db, m.id),
    signups: { total: Number(total), page, pageSize, items: rows.map(signupOut) },
  };
}

export async function marketerSignupsExport(db, publicId, range) {
  const m = await findMarketer(db, publicId);
  return { marketer: m, rows: (await signupRows(db, m.id, range)).map(signupOut) };
}

export const updateSchema = z.object({
  status: z.enum(['active', 'suspended']).optional(),
  note: z.string().trim().max(2000).nullable().optional(),
});

export async function updateMarketer(db, publicId, input, staffId) {
  const m = await findMarketer(db, publicId);
  const patch = { updated_by: staffId, updated_at: db.fn.now() };
  if (input.status) patch.status = input.status;
  if (input.note !== undefined) patch.note = input.note || null;
  await db('marketers').where({ id: m.id }).update(patch);
  return { before: { status: m.status }, after: await marketerDetail(db, publicId) };
}

/** For Admin › Users: the marketer who signed this customer up, if any. */
export async function marketerOf(db, userId) {
  const r = await db('users as c')
    .join('marketers as m', 'm.id', 'c.marketer_id')
    .join('users as u', 'u.id', 'm.user_id')
    .where('c.id', userId)
    .first('m.public_id', 'm.code', 'u.first_name', 'u.last_name');
  return r ? { id: r.public_id, code: r.code, name: `${r.first_name} ${r.last_name}` } : null;
}
