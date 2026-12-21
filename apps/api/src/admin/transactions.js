import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { decrypt } from '../lib/crypto.js';
import { koboToNaira } from '../vtpass/mapping.js';
import { audit } from '../auth/audit.js';
import { reconcileAction } from '../vtpass/reconcile.js';
import { lagosMidnight } from './period.js';

/**
 * Admin › Transactions: search every order, see the full provider exchange, requery,
 * mark resolved, request a refund (maker-checker), export.
 */

const escapeLike = (q) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
const DAY = 86_400_000;

function base(db) {
  return db('transactions as t')
    .join('users as u', 'u.id', 't.user_id')
    .join('services as s', 's.id', 't.service_id')
    .join('service_categories as c', 'c.id', 's.category_id')
    .leftJoin('service_variations as v', 'v.id', 't.variation_id');
}

function filtered(db, f) {
  const q = base(db).whereNot('t.status', 'initiated');
  if (f.status === 'open') q.whereIn('t.status', ['pending', 'processing']);
  else if (f.status) q.where('t.status', f.status);
  if (f.category) q.where('c.slug', f.category);
  if (f.service) q.where('s.code', f.service);
  if (f.channel) q.where('t.channel', f.channel);
  if (f.needsReview) q.where('t.needs_review', true).whereNull('t.resolved_at');
  if (f.user) q.where('u.public_id', f.user);
  if (f.from) q.where('t.created_at', '>=', lagosMidnight(f.from));
  if (f.to) q.where('t.created_at', '<', new Date(lagosMidnight(f.to).getTime() + DAY));
  if (f.minAmount != null) q.where('t.total', '>=', f.minAmount);
  if (f.maxAmount != null) q.where('t.total', '<=', f.maxAmount);
  if (f.q) {
    const like = escapeLike(f.q);
    q.where((w) =>
      w
        .where('t.reference', f.q)
        .orWhere('t.request_id', f.q)
        .orWhere('t.provider_transaction_id', f.q)
        .orWhere('t.beneficiary', 'like', like)
        .orWhere('u.email', 'like', like)
        .orWhereRaw("CONCAT(u.first_name, ' ', u.last_name) LIKE ?", [like]),
    );
  }
  return q;
}

const LIST_COLUMNS = [
  't.id',
  't.reference',
  't.request_id',
  't.beneficiary',
  't.amount',
  't.total',
  't.discount',
  't.cost',
  't.profit',
  't.status',
  't.channel',
  't.needs_review',
  't.resolved_at',
  't.provider_message',
  't.created_at',
  't.completed_at',
  'u.public_id as user_id',
  'u.first_name',
  'u.last_name',
  'u.email',
  's.code as service_code',
  's.name as service_name',
  's.short_name',
  'c.slug as category',
  'v.name as variation_name',
];

function listItem(t) {
  return {
    reference: t.reference,
    requestId: t.request_id,
    user: { id: t.user_id, name: `${t.first_name} ${t.last_name}`, email: t.email },
    service: { code: t.service_code, name: t.short_name || t.service_name, category: t.category },
    variation: t.variation_name,
    beneficiary: t.beneficiary,
    amount: Number(t.amount),
    total: Number(t.total),
    cost: t.cost == null ? null : Number(t.cost),
    profit: t.profit == null ? null : Number(t.profit),
    status: t.status,
    channel: t.channel,
    needsReview: Boolean(t.needs_review) && !t.resolved_at,
    providerMessage: t.provider_message,
    createdAt: t.created_at,
    completedAt: t.completed_at,
  };
}

export async function listTransactions(db, f) {
  const { page = 1, pageSize = 25 } = f;
  const q = filtered(db, f);
  const [sum] = await q
    .clone()
    .select(
      db.raw('COUNT(*) as n'),
      db.raw("SUM(CASE WHEN t.status = 'successful' THEN t.total ELSE 0 END) as revenue"),
      db.raw(
        "SUM(CASE WHEN t.status = 'successful' THEN COALESCE(t.profit, 0) ELSE 0 END) as profit",
      ),
      db.raw("SUM(t.status = 'successful') as ok"),
      db.raw("SUM(t.status IN ('failed', 'reversed')) as failed"),
      db.raw("SUM(t.status IN ('pending', 'processing')) as open"),
    );
  const rows = await q
    .select(LIST_COLUMNS)
    .orderBy('t.created_at', 'desc')
    .orderBy('t.id', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    items: rows.map(listItem),
    summary: {
      count: Number(sum.n),
      revenue: Number(sum.revenue || 0),
      profit: Number(sum.profit || 0),
      successful: Number(sum.ok || 0),
      failed: Number(sum.failed || 0),
      open: Number(sum.open || 0),
    },
    total: Number(sum.n),
    page,
    pageSize,
  };
}

export async function exportTransactions(db, f) {
  const rows = await filtered(db, f)
    .select(LIST_COLUMNS)
    .orderBy('t.created_at', 'desc')
    .limit(50_000);
  const header = [
    'Reference',
    'Date (UTC)',
    'Customer',
    'Email',
    'Category',
    'Service',
    'Variation',
    'Beneficiary',
    'Face value (NGN)',
    'Charged (NGN)',
    'Provider cost (NGN)',
    'Profit (NGN)',
    'Status',
    'Channel',
    'VTpass request ID',
  ];
  const naira = (k) => (k == null ? null : Number(k) / 100);
  return {
    header,
    rows: rows.map((t) => [
      t.reference,
      t.created_at,
      `${t.first_name} ${t.last_name}`,
      t.email,
      t.category,
      t.short_name || t.service_name,
      t.variation_name,
      t.beneficiary,
      naira(t.amount),
      naira(t.total),
      naira(t.cost),
      naira(t.profit),
      t.status,
      t.channel,
      t.request_id,
    ]),
  };
}

async function load(db, reference) {
  const t = await base(db)
    .where('t.reference', String(reference).slice(0, 40))
    .first(
      't.*',
      'u.public_id as user_public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.phone as user_phone',
      's.code as service_code',
      's.name as service_name',
      's.short_name',
      'c.slug as category',
      'c.name as category_name',
      'v.name as variation_name',
      'v.code as variation_code',
      'v.fixed_price',
    );
  if (!t) throw new HttpError(404, 'NOT_FOUND', 'Transaction not found.');
  return t;
}

/** The request we sent VTpass. It is deterministic, so we rebuild it from the order. */
function providerRequest(t, meta) {
  const body = {
    request_id: t.request_id,
    serviceID: t.service_code,
    billersCode: t.beneficiary,
    phone: t.phone,
  };
  if (t.variation_code) body.variation_code = t.variation_code;
  if (!t.fixed_price) body.amount = koboToNaira(Number(t.amount));
  if (meta.subscriptionType) body.subscription_type = meta.subscriptionType;
  if (t.quantity > 1) body.quantity = t.quantity;
  return body;
}

export async function transactionDetail(db, reference, { permissions }) {
  const t = await load(db, reference);
  const meta = parseJson(t.meta, {});
  const [events, refunds, recon, resolver, ledger] = await Promise.all([
    db('transaction_events as e')
      .leftJoin('users as a', 'a.id', 'e.actor_id')
      .where('e.transaction_id', t.id)
      .orderBy('e.id')
      .select('e.status', 'e.note', 'e.created_at', 'a.first_name', 'a.last_name'),
    db('refund_requests as r')
      .join('users as m', 'm.id', 'r.requested_by')
      .leftJoin('users as c', 'c.id', 'r.decided_by')
      .where('r.transaction_id', t.id)
      .orderBy('r.id', 'desc')
      .select(
        'r.id',
        'r.amount',
        'r.note',
        'r.status',
        'r.decision_note',
        'r.created_at',
        'r.decided_at',
        'm.first_name as maker',
        'c.first_name as checker',
      ),
    db('reconciliation_items').where({ transaction_id: t.id }).first(),
    t.resolved_by
      ? db('users').where({ id: t.resolved_by }).first('first_name', 'last_name')
      : null,
    db('ledger_transactions as l')
      .where({ source_type: 'transaction', source_id: t.id })
      .orderBy('l.id')
      .select('l.reference', 'l.type', 'l.description', 'l.created_at'),
  ]);
  const name = (f, l) => (f ? `${f} ${l || ''}`.trim() : null);
  return {
    reference: t.reference,
    requestId: t.request_id,
    user: {
      id: t.user_public_id,
      name: name(t.first_name, t.last_name),
      email: t.email,
      phone: t.user_phone,
    },
    service: {
      code: t.service_code,
      name: t.service_name,
      shortName: t.short_name || t.service_name,
      category: t.category,
      categoryName: t.category_name,
    },
    variation: t.variation_name,
    beneficiary: t.beneficiary,
    phone: t.phone,
    quantity: t.quantity,
    customerName: t.customer_name,
    customerAddress: t.customer_address,
    units: meta.units ?? null,
    amount: Number(t.amount),
    fee: Number(t.fee),
    discount: Number(t.discount),
    promoDiscount: Number(t.promo_discount || 0),
    cashback: Number(t.cashback || 0),
    total: Number(t.total),
    cost: t.cost == null ? null : Number(t.cost),
    commission: t.commission == null ? null : Number(t.commission),
    profit: t.profit == null ? null : Number(t.profit),
    status: t.status,
    channel: t.channel,
    hasSecrets: Boolean(t.secrets_enc),
    needsReview: Boolean(t.needs_review),
    resolution: t.resolved_at
      ? {
          by: name(resolver?.first_name, resolver?.last_name),
          at: t.resolved_at,
          note: t.resolution_note,
        }
      : null,
    reconciliation: recon ? { resolution: recon.resolution, note: recon.note } : null,
    provider: {
      code: t.provider_code,
      status: t.provider_status,
      message: t.provider_message,
      transactionId: t.provider_transaction_id,
      calledAt: t.provider_called_at,
      requeryAttempts: t.requery_attempts,
      nextRequeryAt: t.next_requery_at,
      request: providerRequest(t, meta),
      response: parseJson(t.provider_response),
    },
    events: events.map((e) => ({
      status: e.status,
      note: e.note,
      by: name(e.first_name, e.last_name),
      at: e.created_at,
    })),
    ledger: permissions.includes('wallet.read')
      ? ledger.map((l) => ({
          reference: l.reference,
          type: l.type,
          description: l.description,
          at: l.created_at,
        }))
      : [],
    refunds: refunds.map((r) => ({
      id: Number(r.id),
      amount: Number(r.amount),
      note: r.note,
      status: r.status,
      requestedBy: r.maker,
      decidedBy: r.checker,
      decisionNote: r.decision_note,
      createdAt: r.created_at,
      decidedAt: r.decided_at,
    })),
    createdAt: t.created_at,
    completedAt: t.completed_at,
  };
}

/** Show the token/PIN of a delivered order (to read it to a customer). Audit-logged. */
export async function revealSecrets(db, req, reference) {
  const t = await load(db, reference);
  if (!t.secrets_enc) throw new HttpError(404, 'NO_SECRETS', 'This order has no token or PIN.');
  let secrets;
  try {
    secrets = JSON.parse(decrypt(t.secrets_enc));
  } catch {
    throw new HttpError(500, 'DECRYPT_FAILED', 'Couldn’t read the stored token.');
  }
  await audit(db, req, {
    action: 'transactions.reveal_token',
    entityType: 'transaction',
    entityId: t.reference,
  });
  return { secrets };
}

export async function requeryOrder(db, req, reference) {
  const t = await load(db, reference);
  if (!['pending', 'processing', 'successful'].includes(t.status))
    throw new HttpError(409, 'ALREADY_FINAL', `This order is already ${t.status}.`);
  const before = t.status;
  const out = await reconcileAction(db, { kind: 'requery', transactionId: t.id }, req.user);
  await audit(db, req, {
    action: 'transactions.requery',
    entityType: 'transaction',
    entityId: t.reference,
    before: { status: before },
    after: { status: out.transaction.status },
  });
  return { status: out.transaction.status };
}

/** Close a needs-review flag or note how an issue was handled. Never moves money. */
export async function resolveOrder(db, req, reference, { note }) {
  const t = await load(db, reference);
  if (t.resolved_at) throw new HttpError(409, 'ALREADY_RESOLVED', 'Already marked resolved.');
  await db('transactions').where({ id: t.id }).update({
    needs_review: false,
    resolved_by: req.user.id,
    resolved_at: new Date(),
    resolution_note: note,
  });
  await audit(db, req, {
    action: 'transactions.resolve',
    entityType: 'transaction',
    entityId: t.reference,
    before: { needsReview: Boolean(t.needs_review) },
    after: { note },
  });
  return { ok: true };
}

/** Maker step of a refund: a second staff member with refunds.approve must approve it. */
export async function requestOrderRefund(db, req, reference, { note }) {
  const t = await load(db, reference);
  const out = await reconcileAction(db, { kind: 'refund', transactionId: t.id, note }, req.user);
  await audit(db, req, {
    action: 'transactions.refund_request',
    entityType: 'refund_request',
    entityId: out.refundRequest.id,
    after: { reference: t.reference, amount: Number(out.refundRequest.amount), note },
  });
  return { refundRequest: { id: Number(out.refundRequest.id), status: 'pending' } };
}
