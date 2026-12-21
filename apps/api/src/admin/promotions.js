import { HttpError } from '../lib/errors.js';
import { audit } from '../auth/audit.js';
import { getSetting, setSetting } from '../services/settings.js';
import { normalizeCode } from '../promotions/promo.js';

/** Admin › Promotions: promo codes, cashback rules and the referral programme. */

const like = (q) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
const num = (v) => (v == null ? null : Number(v));
const notFound = (what) => new HttpError(404, 'NOT_FOUND', `${what} not found.`);

/** active | scheduled | expired | paused, from flags and dates. */
export function promoState(row, now = new Date()) {
  if (!row.is_active) return 'paused';
  if (row.ends_at && new Date(row.ends_at) <= now) return 'expired';
  if (row.starts_at && new Date(row.starts_at) > now) return 'scheduled';
  return 'active';
}

async function scopeNames(db, rows) {
  const catIds = [...new Set(rows.map((r) => r.category_id).filter(Boolean))];
  const svcIds = [...new Set(rows.map((r) => r.service_id).filter(Boolean))];
  const [cats, svcs] = await Promise.all([
    catIds.length ? db('service_categories').whereIn('id', catIds).select('id', 'name') : [],
    svcIds.length ? db('services').whereIn('id', svcIds).select('id', 'name') : [],
  ]);
  const c = new Map(cats.map((x) => [x.id, x.name]));
  const s = new Map(svcs.map((x) => [x.id, x.name]));
  return (r) =>
    r.service_id
      ? { type: 'service', id: r.service_id, name: s.get(r.service_id) || 'Unknown service' }
      : r.category_id
        ? { type: 'category', id: r.category_id, name: c.get(r.category_id) || 'Unknown' }
        : { type: 'all', id: null, name: 'All services' };
}

const serializePromo = (r, scope) => ({
  id: r.id,
  code: r.code,
  description: r.description,
  valueType: r.value_type,
  value: Number(r.value),
  maxDiscount: num(r.max_discount),
  minAmount: Number(r.min_amount),
  scope: scope(r),
  usageLimit: num(r.usage_limit),
  perUserLimit: Number(r.per_user_limit),
  firstPurchaseOnly: Boolean(r.first_purchase_only),
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  isActive: Boolean(r.is_active),
  state: promoState(r),
  redemptions: Number(r.redemptions || 0),
  discountTotal: Number(r.discount_total || 0),
  createdAt: r.created_at,
});

export async function listPromoCodes(db, { q, state } = {}) {
  const query = db('promo_codes as p')
    .leftJoin(
      db('promo_redemptions')
        .where({ status: 'applied' })
        .groupBy('promo_code_id')
        .select('promo_code_id')
        .count({ redemptions: '*' })
        .sum({ discount_total: 'discount' })
        .as('r'),
      'r.promo_code_id',
      'p.id',
    )
    .select('p.*', 'r.redemptions', 'r.discount_total')
    .orderBy('p.id', 'desc')
    .limit(500);
  if (q)
    query.where((w) =>
      w.where('p.code', 'like', like(q)).orWhere('p.description', 'like', like(q)),
    );
  let rows = await query;
  if (state) rows = rows.filter((r) => promoState(r) === state);
  const scope = await scopeNames(db, rows);
  const items = rows.map((r) => serializePromo(r, scope));
  return {
    items,
    summary: {
      active: items.filter((p) => p.state === 'active').length,
      redemptions: items.reduce((s, p) => s + p.redemptions, 0),
      discountTotal: items.reduce((s, p) => s + p.discountTotal, 0),
    },
  };
}

async function getPromo(db, id) {
  const { items } = await listPromoCodes(db);
  const p = items.find((x) => x.id === Number(id));
  if (!p) throw notFound('Promo code');
  return p;
}

async function checkScope(db, { categoryId, serviceId }) {
  if (serviceId && !(await db('services').where({ id: serviceId }).first('id')))
    throw new HttpError(422, 'VALIDATION_ERROR', 'Pick a service from the catalogue.', {
      fields: { serviceId: 'Unknown service' },
    });
  if (categoryId && !(await db('service_categories').where({ id: categoryId }).first('id')))
    throw new HttpError(422, 'VALIDATION_ERROR', 'Pick a category from the catalogue.', {
      fields: { categoryId: 'Unknown category' },
    });
}

function checkDates(startsAt, endsAt) {
  if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt))
    throw new HttpError(422, 'VALIDATION_ERROR', 'The end must be after the start.', {
      fields: { endsAt: 'Must be after the start' },
    });
}

const promoRow = (input) => {
  const row = {};
  const map = {
    description: 'description',
    valueType: 'value_type',
    value: 'value',
    maxDiscount: 'max_discount',
    minAmount: 'min_amount',
    usageLimit: 'usage_limit',
    perUserLimit: 'per_user_limit',
    firstPurchaseOnly: 'first_purchase_only',
    startsAt: 'starts_at',
    endsAt: 'ends_at',
    isActive: 'is_active',
  };
  for (const [k, col] of Object.entries(map))
    if (input[k] !== undefined)
      row[col] = (k === 'startsAt' || k === 'endsAt') && input[k] ? new Date(input[k]) : input[k];
  if (input.scope !== undefined) {
    row.category_id = input.scope.type === 'category' ? input.scope.id : null;
    row.service_id = input.scope.type === 'service' ? input.scope.id : null;
  }
  return row;
};

function checkValue(valueType, value) {
  if (valueType === 'percent' && (value < 1 || value > 10_000))
    throw new HttpError(422, 'VALIDATION_ERROR', 'A percentage must be between 0.01% and 100%.', {
      fields: { value: 'Between 0.01% and 100%' },
    });
}

const scopeIds = (scope) => ({
  categoryId: scope?.type === 'category' ? scope.id : null,
  serviceId: scope?.type === 'service' ? scope.id : null,
});

export async function createPromoCode(db, req, input) {
  const code = normalizeCode(input.code);
  if (await db('promo_codes').where({ code }).first('id'))
    throw new HttpError(409, 'CODE_TAKEN', 'That code already exists.', {
      fields: { code: 'Already exists' },
    });
  checkValue(input.valueType, input.value);
  checkDates(input.startsAt, input.endsAt);
  await checkScope(db, scopeIds(input.scope));
  const [id] = await db('promo_codes').insert({
    code,
    ...promoRow(input),
    created_by: req.user.id,
  });
  const after = await getPromo(db, id);
  await audit(db, req, { action: 'promo.create', entityType: 'promo_code', entityId: id, after });
  return after;
}

export async function updatePromoCode(db, req, id, input) {
  const before = await getPromo(db, id);
  const valueType = input.valueType ?? before.valueType;
  checkValue(valueType, input.value ?? before.value);
  checkDates(
    input.startsAt !== undefined ? input.startsAt : before.startsAt,
    input.endsAt !== undefined ? input.endsAt : before.endsAt,
  );
  if (input.scope) await checkScope(db, scopeIds(input.scope));
  // Changing what a code is worth after people have used it rewrites history in reports.
  if (
    before.redemptions > 0 &&
    (valueType !== before.valueType || (input.value ?? before.value) !== before.value)
  )
    throw new HttpError(
      409,
      'PROMO_IN_USE',
      'This code has been used, so its value can’t change. Pause it and create a new code.',
    );
  const row = promoRow(input);
  if (Object.keys(row).length) await db('promo_codes').where({ id }).update(row);
  const after = await getPromo(db, id);
  await audit(db, req, {
    action: 'promo.update',
    entityType: 'promo_code',
    entityId: id,
    before,
    after,
  });
  return after;
}

export async function deletePromoCode(db, req, id) {
  const before = await getPromo(db, id);
  const used = await db('promo_redemptions').where({ promo_code_id: id }).first('id');
  if (used)
    throw new HttpError(
      409,
      'PROMO_IN_USE',
      'This code has been used, so it’s kept for reporting. Pause it instead.',
    );
  await db('promo_codes').where({ id }).del();
  await audit(db, req, { action: 'promo.delete', entityType: 'promo_code', entityId: id, before });
}

export async function promoRedemptions(db, id, { page = 1, pageSize = 25 } = {}) {
  await getPromo(db, id);
  const base = db('promo_redemptions as r').where('r.promo_code_id', id);
  const [{ n }] = await base.clone().count({ n: '*' });
  const rows = await base
    .join('users as u', 'u.id', 'r.user_id')
    .join('transactions as t', 't.id', 'r.transaction_id')
    .orderBy('r.id', 'desc')
    .offset((page - 1) * pageSize)
    .limit(pageSize)
    .select(
      'r.discount',
      'r.status',
      'r.created_at',
      'u.public_id',
      'u.first_name',
      'u.last_name',
      't.reference',
      't.total',
    );
  return {
    total: Number(n),
    page,
    pageSize,
    items: rows.map((r) => ({
      user: { id: r.public_id, name: `${r.first_name} ${r.last_name}` },
      reference: r.reference,
      total: Number(r.total),
      discount: Number(r.discount),
      status: r.status,
      createdAt: r.created_at,
    })),
  };
}

// ── Cashback ──

const serializeRule = (r, scope) => ({
  id: r.id,
  name: r.name,
  percentBp: Number(r.percent_bp),
  cap: num(r.cap),
  minAmount: Number(r.min_amount),
  scope: scope(r),
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  isActive: Boolean(r.is_active),
  state: promoState(r),
  createdAt: r.created_at,
});

export async function listCashbackRules(db) {
  const rows = await db('cashback_rules').orderBy('id', 'desc');
  const scope = await scopeNames(db, rows);
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [paid] = await db('transactions')
    .where('cashback', '>', 0)
    .where('status', 'successful')
    .where('created_at', '>=', since)
    .count({ n: '*' })
    .sum({ total: 'cashback' });
  return {
    items: rows.map((r) => serializeRule(r, scope)),
    summary: { last30Days: { count: Number(paid.n), total: Number(paid.total || 0) } },
  };
}

async function getRule(db, id) {
  const { items } = await listCashbackRules(db);
  const r = items.find((x) => x.id === Number(id));
  if (!r) throw notFound('Cashback rule');
  return r;
}

const ruleRow = (input) => {
  const row = {};
  const map = {
    name: 'name',
    percentBp: 'percent_bp',
    cap: 'cap',
    minAmount: 'min_amount',
    startsAt: 'starts_at',
    endsAt: 'ends_at',
    isActive: 'is_active',
  };
  for (const [k, col] of Object.entries(map))
    if (input[k] !== undefined)
      row[col] = (k === 'startsAt' || k === 'endsAt') && input[k] ? new Date(input[k]) : input[k];
  if (input.scope !== undefined) {
    row.category_id = input.scope.type === 'category' ? input.scope.id : null;
    row.service_id = input.scope.type === 'service' ? input.scope.id : null;
  }
  return row;
};

export async function createCashbackRule(db, req, input) {
  checkDates(input.startsAt, input.endsAt);
  await checkScope(db, scopeIds(input.scope));
  const [id] = await db('cashback_rules').insert(ruleRow(input));
  const after = await getRule(db, id);
  await audit(db, req, {
    action: 'cashback.create',
    entityType: 'cashback_rule',
    entityId: id,
    after,
  });
  return after;
}

export async function updateCashbackRule(db, req, id, input) {
  const before = await getRule(db, id);
  checkDates(
    input.startsAt !== undefined ? input.startsAt : before.startsAt,
    input.endsAt !== undefined ? input.endsAt : before.endsAt,
  );
  if (input.scope) await checkScope(db, scopeIds(input.scope));
  const row = ruleRow(input);
  if (Object.keys(row).length) await db('cashback_rules').where({ id }).update(row);
  const after = await getRule(db, id);
  await audit(db, req, {
    action: 'cashback.update',
    entityType: 'cashback_rule',
    entityId: id,
    before,
    after,
  });
  return after;
}

export async function deleteCashbackRule(db, req, id) {
  const before = await getRule(db, id);
  await db('cashback_rules').where({ id }).del();
  await audit(db, req, {
    action: 'cashback.delete',
    entityType: 'cashback_rule',
    entityId: id,
    before,
  });
}

// ── Referrals ──

export async function referralProgram(db) {
  const cfg = await getSetting(db, 'referrals');
  const [totals, referred, recent, top] = await Promise.all([
    db('referral_rewards')
      .groupBy('status')
      .select('status')
      .count({ n: '*' })
      .sum({ paid: db.raw('referrer_amount + referee_amount') }),
    db('users').whereNotNull('referred_by').count({ n: '*' }),
    db('referral_rewards as r')
      .join('users as a', 'a.id', 'r.referrer_id')
      .join('users as b', 'b.id', 'r.referee_id')
      .orderBy('r.id', 'desc')
      .limit(25)
      .select(
        'r.id',
        'r.trigger',
        'r.trigger_amount',
        'r.referrer_amount',
        'r.referee_amount',
        'r.status',
        'r.note',
        'r.created_at',
        'a.public_id as referrer_id',
        'a.first_name as referrer_first',
        'a.last_name as referrer_last',
        'b.public_id as referee_id',
        'b.first_name as referee_first',
        'b.last_name as referee_last',
      ),
    db('users as u')
      .join('users as r', 'r.referred_by', 'u.id')
      .groupBy('u.id', 'u.public_id', 'u.first_name', 'u.last_name')
      .orderBy('n', 'desc')
      .limit(5)
      .select('u.public_id', 'u.first_name', 'u.last_name')
      .count({ n: '*' }),
  ]);
  const by = Object.fromEntries(totals.map((t) => [t.status, t]));
  return {
    settings: {
      enabled: Boolean(cfg?.enabled),
      trigger: cfg?.trigger || 'first_funding',
      minAmount: Number(cfg?.minAmount || 0),
      referrerBonus: Number(cfg?.referrerBonus || 0),
      refereeBonus: Number(cfg?.refereeBonus || 0),
    },
    stats: {
      referred: Number(referred[0].n),
      credited: Number(by.credited?.n || 0),
      skipped: Number(by.skipped?.n || 0),
      paid: Number(by.credited?.paid || 0),
    },
    topReferrers: top.map((u) => ({
      id: u.public_id,
      name: `${u.first_name} ${u.last_name}`,
      referred: Number(u.n),
    })),
    recent: recent.map((r) => ({
      id: Number(r.id),
      referrer: { id: r.referrer_id, name: `${r.referrer_first} ${r.referrer_last}` },
      referee: { id: r.referee_id, name: `${r.referee_first} ${r.referee_last}` },
      trigger: r.trigger,
      triggerAmount: Number(r.trigger_amount),
      referrerAmount: Number(r.referrer_amount),
      refereeAmount: Number(r.referee_amount),
      status: r.status,
      note: r.note,
      createdAt: r.created_at,
    })),
  };
}

export async function updateReferralProgram(db, req, input) {
  const before = await getSetting(db, 'referrals');
  const after = { ...before, ...input };
  await setSetting(db, 'referrals', after);
  await audit(db, req, {
    action: 'settings.update',
    entityType: 'setting',
    entityId: 'referrals',
    before,
    after,
  });
  return referralProgram(db);
}
