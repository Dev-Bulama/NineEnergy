import crypto from 'node:crypto';
import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { logger } from '../lib/logger.js';
import { vtpass, ProviderNoResponse } from './client.js';
import { nairaToKobo, lagosStamp } from './mapping.js';
import { getSetting } from '../services/settings.js';
import { mirrorResponse } from './mirror.js';
import { applyOutcome, requeryTransaction } from '../orders/purchase.js';
import { notifyStaff } from '../admin/workQueue.js';

// ── File import (VTpass dashboard export: CSV or Excel) ──────────────────────────────

/** Our fields and the header names VTpass exports (and common variants) map from. */
export const IMPORT_FIELDS = {
  provider_transaction_id: [
    'transaction id',
    'transactionid',
    'transaction_id',
    'trans id',
    'txn id',
    'id',
  ],
  request_id: ['request id', 'requestid', 'request_id', 'reference', 'ref', 'request ref'],
  product_name: ['product', 'product name', 'service', 'service name', 'description', 'type'],
  service_code: ['service id', 'serviceid', 'service_id'],
  beneficiary: [
    'unique element',
    'unique_element',
    'phone',
    'phone number',
    'beneficiary',
    'recipient',
    'meter number',
    'smartcard',
    'billers code',
    'billerscode',
    'customer',
  ],
  amount: ['amount', 'unit price', 'unit_price', 'face value', 'value'],
  commission: ['commission', 'discount', 'earning', 'earnings'],
  total_charged: [
    'total',
    'total amount',
    'total_amount',
    'amount charged',
    'amount paid',
    'charged',
    'debit',
  ],
  status: ['status', 'transaction status', 'state'],
  vtpass_date: ['date', 'transaction date', 'created at', 'created_at', 'date created', 'time'],
};
const REQUIRED = ['amount', 'status'];

/** RFC 4180 CSV parser (quotes, escaped quotes, CRLF, BOM). */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let q = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

export function autoMap(headers) {
  const norm = headers.map((h) =>
    String(h ?? '')
      .trim()
      .toLowerCase()
      .replace(/[_\s]+/g, ' '),
  );
  const mapping = {};
  for (const [field, names] of Object.entries(IMPORT_FIELDS)) {
    const idx = norm.findIndex(
      (h, i) =>
        names.some((n) => h === n.replace(/_/g, ' ')) && !Object.values(mapping).includes(i),
    );
    if (idx >= 0) mapping[field] = idx;
  }
  return mapping;
}

export function normalizeStatus(raw) {
  const s = String(raw || '')
    .trim()
    .toLowerCase();
  if (/deliver|success|complete|approved/.test(s)) return 'successful';
  if (/revers|refund/.test(s)) return 'reversed';
  if (/fail|declin|cancel|error/.test(s)) return 'failed';
  if (/pend|process|initiat|queue/.test(s)) return 'pending';
  return null;
}

function parseDate(v) {
  if (v instanceof Date) return v;
  if (v == null || v === '') return null;
  const s = String(v).trim();
  // 21/12/2026 14:30 or 21-12-2026 → day-first (Nigerian exports)
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m)
    return new Date(
      `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${(m[4] || '0').padStart(2, '0')}:${m[5] || '00'}:${m[6] || '00'}+01:00`,
    );
  const d = new Date(
    /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) || !/\d{2}:\d{2}/.test(s) ? s : `${s.replace(' ', 'T')}+01:00`,
  );
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Turn one spreadsheet row into a vtpass_transactions row (or an error). */
export function rowFromSheet(cells, mapping, index) {
  const get = (f) => (mapping[f] == null ? null : cells[mapping[f]]);
  const str = (f, n) => {
    const v = get(f);
    return v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, n);
  };
  const status = normalizeStatus(get('status'));
  const amount = nairaToKobo(get('amount'));
  const errors = [];
  if (amount == null) errors.push('amount is not a number');
  if (!status) errors.push(`unknown status “${get('status') ?? ''}”`);
  const providerId = str('provider_transaction_id', 60);
  const requestId = str('request_id', 60);
  const row = {
    provider_transaction_id: providerId,
    request_id: requestId,
    product_name: str('product_name', 150),
    service_code: str('service_code', 80),
    beneficiary: str('beneficiary', 80),
    amount,
    commission: nairaToKobo(get('commission')),
    total_charged: nairaToKobo(get('total_charged')),
    status,
    raw_status: str('status', 60),
    vtpass_date: parseDate(get('vtpass_date')),
  };
  row.dedupe_key =
    providerId ||
    (requestId
      ? `req:${requestId}`
      : `row:${crypto.createHash('sha256').update(JSON.stringify(cells)).digest('hex').slice(0, 40)}`);
  return { index, row, errors };
}

async function readSheet(fileName, buffer) {
  if (/\.xlsx$/i.test(fileName)) {
    const mod = await import('read-excel-file/node');
    const read = mod.readSheet || mod.default;
    const rows = await read(buffer);
    return rows.map((r) => r.map((c) => (c instanceof Date ? c : c == null ? '' : c)));
  }
  if (/\.csv$/i.test(fileName) || /\.txt$/i.test(fileName))
    return parseCsv(buffer.toString('utf8'));
  throw new HttpError(422, 'UNSUPPORTED_FILE', 'Upload the VTpass export as .csv or .xlsx.');
}

const MAX_ROWS = 20_000;

/** Step 1: parse, auto-map columns, validate, and keep the file until the admin confirms. */
export async function previewTransactionsFile(
  db,
  { fileName, contentBase64, mapping: given },
  userId,
) {
  const buffer = Buffer.from(contentBase64, 'base64');
  if (!buffer.length) throw new HttpError(422, 'EMPTY_FILE', 'The file is empty.');
  const rows = await readSheet(fileName, buffer);
  if (rows.length < 2) throw new HttpError(422, 'EMPTY_FILE', 'No rows found under the header.');
  if (rows.length - 1 > MAX_ROWS)
    throw new HttpError(
      422,
      'TOO_MANY_ROWS',
      `Split the file: at most ${MAX_ROWS.toLocaleString()} rows per upload.`,
    );
  const headers = rows[0].map((h) => String(h ?? '').trim());
  const mapping = given || autoMap(headers);
  const missing = REQUIRED.filter((f) => mapping[f] == null);
  const body = rows.slice(1);
  const parsed = missing.length ? [] : body.map((cells, i) => rowFromSheet(cells, mapping, i + 2));
  const invalid = parsed.filter((p) => p.errors.length);
  const [id] = await db('vtpass_import_runs').insert({
    kind: 'transactions_file',
    status: 'previewed',
    file_name: String(fileName).slice(0, 200),
    counts: JSON.stringify({ rows: body.length, invalid: invalid.length }),
    payload: JSON.stringify({
      headers,
      rows: body.map((r) => r.map((c) => (c instanceof Date ? c.toISOString() : c))),
    }),
    created_by: userId,
  });
  return {
    runId: id,
    fileName,
    headers,
    mapping,
    fields: Object.keys(IMPORT_FIELDS),
    missingRequired: missing,
    totalRows: body.length,
    invalidRows: invalid.length,
    preview: parsed.slice(0, 50).map((p) => ({ line: p.index, ...p.row, errors: p.errors })),
    errors: invalid.slice(0, 50).map((p) => ({ line: p.index, errors: p.errors })),
  };
}

/** Step 2: import with the (possibly corrected) mapping. Re-uploading the same export is safe. */
export async function confirmTransactionsFile(db, runId, { mapping }, userId) {
  const run = await db('vtpass_import_runs')
    .where({ id: runId, kind: 'transactions_file' })
    .first();
  if (!run) throw new HttpError(404, 'NOT_FOUND', 'Import not found.');
  if (run.status !== 'previewed')
    throw new HttpError(409, 'ALREADY_APPLIED', 'This file was already imported.');
  const missing = REQUIRED.filter((f) => mapping[f] == null);
  if (missing.length)
    throw new HttpError(
      422,
      'MAPPING_INCOMPLETE',
      `Map these columns first: ${missing.join(', ')}.`,
    );
  const { rows } = parseJson(run.payload, { rows: [] });
  const counts = { rows: rows.length, inserted: 0, updated: 0, skipped: 0, invalid: 0 };
  const errors = [];
  await db('vtpass_import_runs').where({ id: runId }).update({ status: 'running' });
  for (const [i, cells] of rows.entries()) {
    const { row, errors: rowErrors } = rowFromSheet(cells, mapping, i + 2);
    if (rowErrors.length) {
      counts.invalid += 1;
      if (errors.length < 200) errors.push({ line: i + 2, errors: rowErrors });
      continue;
    }
    const existing = await db('vtpass_transactions')
      .where({ dedupe_key: row.dedupe_key })
      .first('id', 'status');
    if (existing) {
      if (existing.status === row.status) counts.skipped += 1;
      else {
        await db('vtpass_transactions')
          .where({ id: existing.id })
          .update({ status: row.status, raw_status: row.raw_status });
        counts.updated += 1;
      }
      continue;
    }
    await db('vtpass_transactions').insert({
      ...row,
      raw: JSON.stringify(cells).slice(0, 10_000),
      source: 'file',
      import_run_id: runId,
    });
    counts.inserted += 1;
  }
  const matched = await runMatching(db);
  Object.assign(counts, { matched });
  await db('vtpass_import_runs')
    .where({ id: runId })
    .update({
      status: 'completed',
      counts: JSON.stringify(counts),
      errors: JSON.stringify(errors),
      payload: null,
      finished_at: new Date(),
      created_by: run.created_by || userId,
    });
  return { counts, errors };
}

// ── Requery import ───────────────────────────────────────────────────────────────────

/**
 * Requery VTpass for request_ids (ours, and/or pasted by the admin) and record the answers.
 * Our own pending orders are settled through the normal outcome path; nothing else moves money.
 */
export async function requeryImport(db, { requestIds = [], ours = false, limit = 500 }, userId) {
  const client = await vtpass(db);
  const ids = new Set(requestIds.map((r) => String(r).trim()).filter(Boolean));
  if (ours) {
    const rows = await db('transactions')
      .whereNotNull('provider_called_at')
      .orderBy('id', 'desc')
      .limit(limit)
      .select('request_id');
    rows.forEach((r) => ids.add(r.request_id));
  }
  const list = [...ids].slice(0, limit);
  const [runId] = await db('vtpass_import_runs').insert({
    kind: 'transactions_requery',
    status: 'running',
    counts: JSON.stringify({ requested: list.length }),
    created_by: userId,
  });
  const counts = { requested: list.length, found: 0, notFound: 0, errors: 0, settled: 0 };
  const errors = [];
  for (const requestId of list) {
    try {
      const ourTxn = await db('transactions').where({ request_id: requestId }).first();
      if (ourTxn && ['pending', 'processing'].includes(ourTxn.status)) {
        const after = await requeryTransaction(db, ourTxn, { actorId: userId });
        if (after.status !== ourTxn.status) counts.settled += 1;
        counts.found += 1;
        continue;
      }
      const res = await client.requery(requestId);
      if (String(res.code) === '015') {
        counts.notFound += 1;
        continue;
      }
      await mirrorResponse(db, res, {
        source: 'requery',
        transactionId: ourTxn?.id || null,
        importRunId: runId,
      });
      counts.found += 1;
    } catch (err) {
      counts.errors += 1;
      if (errors.length < 200)
        errors.push({
          requestId,
          message: err instanceof ProviderNoResponse ? 'No response' : err.message,
        });
    }
  }
  counts.matched = await runMatching(db);
  await db('vtpass_import_runs')
    .where({ id: runId })
    .update({
      status: 'completed',
      counts: JSON.stringify(counts),
      errors: JSON.stringify(errors),
      finished_at: new Date(),
    });
  return { runId, counts, errors };
}

export async function snapshotBalance(db, source = 'manual') {
  const client = await vtpass(db);
  const balance = await client.balance();
  await db('vtpass_balance_snapshots').insert({ balance, source });
  return balance;
}

// ── Matching ─────────────────────────────────────────────────────────────────────────

/** Link unmatched VTpass rows to our transactions: by request_id, then amount + beneficiary + ±10 min. */
export async function runMatching(db) {
  let matched = 0;
  const unmatched = await db('vtpass_transactions')
    .whereNull('matched_transaction_id')
    .whereNull('attached_user_id')
    .select('id', 'request_id', 'beneficiary', 'amount', 'vtpass_date');
  for (const v of unmatched) {
    let t = v.request_id
      ? await db('transactions').where({ request_id: v.request_id }).first('id')
      : null;
    let type = 'request_id';
    if (!t && v.beneficiary && v.amount != null && v.vtpass_date) {
      const at = new Date(v.vtpass_date).getTime();
      t = await db('transactions as t')
        .leftJoin('vtpass_transactions as m', 'm.matched_transaction_id', 't.id')
        .whereNull('m.id')
        .where({ 't.beneficiary': v.beneficiary, 't.amount': v.amount })
        .whereBetween('t.created_at', [new Date(at - 600_000), new Date(at + 600_000)])
        .first('t.id');
      type = 'heuristic';
    }
    if (t) {
      await db('vtpass_transactions')
        .where({ id: v.id })
        .update({ matched_transaction_id: t.id, match_type: type });
      matched += 1;
    }
  }
  return matched;
}

// ── Reconciliation views and actions ─────────────────────────────────────────────────

const comparable = (ours) => (ours === 'processing' ? 'pending' : ours);
const PLATFORM_ONLY_AFTER_MS = 30 * 60_000;

function base(db) {
  return db('vtpass_transactions as v')
    .leftJoin('transactions as t', 't.id', 'v.matched_transaction_id')
    .leftJoin('users as u', 'u.id', 't.user_id')
    .select(
      'v.id',
      'v.request_id',
      'v.provider_transaction_id',
      'v.product_name',
      'v.beneficiary',
      'v.amount',
      'v.commission',
      'v.total_charged',
      'v.status as vtpass_status',
      'v.vtpass_date',
      'v.source',
      'v.match_type',
      'v.resolution',
      'v.resolution_note',
      'v.attached_user_id',
      't.id as transaction_id',
      't.reference',
      't.status as our_status',
      't.total as our_total',
      't.created_at as our_date',
      'u.email as user_email',
    );
}

const mismatchWhere = (q) =>
  q
    .whereNotNull('v.matched_transaction_id')
    .whereRaw("v.status <> (CASE WHEN t.status = 'processing' THEN 'pending' ELSE t.status END)");

/** One reconciliation tab. Resolved rows are hidden unless `includeResolved`. */
export async function reconciliation(
  db,
  { tab = 'mismatch', page = 1, pageSize = 25, includeResolved = false },
) {
  const tabs = {
    matched: () =>
      base(db)
        .whereNotNull('v.matched_transaction_id')
        .whereRaw(
          "v.status = (CASE WHEN t.status = 'processing' THEN 'pending' ELSE t.status END)",
        ),
    mismatch: () => mismatchWhere(base(db)),
    vtpass_only: () => base(db).whereNull('v.matched_transaction_id'),
    platform_only: () =>
      db('transactions as t')
        .join('users as u', 'u.id', 't.user_id')
        .join('services as s', 's.id', 't.service_id')
        .leftJoin('vtpass_transactions as v', 'v.matched_transaction_id', 't.id')
        .leftJoin('reconciliation_items as r', 'r.transaction_id', 't.id')
        .whereNull('v.id')
        .whereIn('t.status', ['successful', 'pending', 'processing'])
        .whereNotNull('t.provider_called_at')
        .where('t.created_at', '<', new Date(Date.now() - PLATFORM_ONLY_AFTER_MS))
        .select(
          't.id as transaction_id',
          't.reference',
          't.request_id',
          't.beneficiary',
          't.amount',
          't.total as our_total',
          't.status as our_status',
          't.created_at as our_date',
          's.name as product_name',
          'u.email as user_email',
          'r.resolution',
          'r.note as resolution_note',
        ),
  };
  if (!tabs[tab]) throw new HttpError(422, 'BAD_TAB', 'Unknown tab.');
  const q = (name) => {
    const qb = tabs[name]();
    if (!includeResolved) qb.whereNull(name === 'platform_only' ? 'r.resolution' : 'v.resolution');
    return qb;
  };
  const counts = {};
  for (const name of Object.keys(tabs)) {
    const [{ n }] = await db.from(q(name).as('x')).count({ n: '*' });
    counts[name] = Number(n);
  }
  const rows = await q(tab)
    .orderBy(tab === 'platform_only' ? 't.id' : 'v.id', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    tab,
    counts,
    page,
    pageSize,
    items: rows.map((r) => ({
      ...r,
      amount: r.amount == null ? null : Number(r.amount),
      commission: r.commission == null ? null : Number(r.commission),
      total_charged: r.total_charged == null ? null : Number(r.total_charged),
      our_total: r.our_total == null ? null : Number(r.our_total),
      expected: r.our_status ? comparable(r.our_status) : null,
    })),
  };
}

/**
 * Admin action on a reconciliation row.
 * kind: requery | resolve | refund | attach. Refunds go through the normal outcome path
 * (pending → refund, successful → reversal), so the ledger stays balanced and idempotent.
 */
export async function reconcileAction(
  db,
  { kind, vtpassId, transactionId, note, userId: attachUserId },
  actor,
) {
  const v = vtpassId ? await db('vtpass_transactions').where({ id: vtpassId }).first() : null;
  if (vtpassId && !v) throw new HttpError(404, 'NOT_FOUND', 'Row not found.');
  const txnId = transactionId || v?.matched_transaction_id;
  const t = txnId ? await db('transactions').where({ id: txnId }).first() : null;

  if (kind === 'requery') {
    if (t) return { transaction: await requeryTransaction(db, t, { actorId: actor.id }) };
    if (!v?.request_id)
      throw new HttpError(422, 'NO_REQUEST_ID', 'This row has no request ID to requery.');
    const client = await vtpass(db);
    const res = await client.requery(v.request_id);
    await mirrorResponse(db, res, { source: 'requery' });
    await runMatching(db);
    return { vtpass: await db('vtpass_transactions').where({ id: v.id }).first() };
  }

  if (kind === 'resolve') {
    if (v)
      await db('vtpass_transactions')
        .where({ id: v.id })
        .update({
          resolution: 'resolved',
          resolution_note: note?.slice(0, 255) || null,
          resolved_by: actor.id,
          resolved_at: new Date(),
        });
    else if (t)
      await db('reconciliation_items')
        .insert({
          transaction_id: t.id,
          resolution: 'resolved',
          note: note?.slice(0, 255) || null,
          resolved_by: actor.id,
          resolved_at: new Date(),
        })
        .onConflict('transaction_id')
        .merge(['resolution', 'note', 'resolved_by', 'resolved_at']);
    else throw new HttpError(422, 'NOTHING_TO_RESOLVE', 'Nothing to resolve.');
    return { ok: true };
  }

  if (kind === 'refund') return requestRefund(db, { t, v, note }, actor);

  if (kind === 'attach') {
    if (!v || v.matched_transaction_id)
      throw new HttpError(
        422,
        'NOT_ATTACHABLE',
        'Only VTpass-only rows can be attached to a user.',
      );
    const who = String(attachUserId || '').trim();
    const u = await db('users')
      .where(who.includes('@') ? { email: who.toLowerCase() } : { public_id: who })
      .first('id');
    if (!u) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found.');
    // Attaching links the record for reporting only. It never moves wallet money.
    await db('vtpass_transactions')
      .where({ id: v.id })
      .update({
        attached_user_id: u.id,
        resolution: 'attached',
        resolution_note: note?.slice(0, 255) || null,
        resolved_by: actor.id,
        resolved_at: new Date(),
      });
    return { ok: true };
  }
  throw new HttpError(422, 'BAD_ACTION', 'Unknown action.');
}

const REFUNDABLE = ['pending', 'processing', 'successful'];

/**
 * Maker step: record a pending refund request. No money moves until a
 * different staff member with refunds.approve approves it.
 */
async function requestRefund(db, { t, v, note }, actor) {
  if (!t)
    throw new HttpError(422, 'NOT_OURS', 'Only orders placed on our platform can be refunded.');
  if (!REFUNDABLE.includes(t.status))
    throw new HttpError(409, 'ALREADY_FINAL', `This order is already ${t.status}.`);
  if (!note)
    throw new HttpError(422, 'VALIDATION_ERROR', 'Add a note explaining the refund.', {
      fields: { note: 'Required for refunds' },
    });
  const existing = await db('refund_requests')
    .where({ transaction_id: t.id, status: 'pending' })
    .first('id');
  if (existing)
    throw new HttpError(
      409,
      'REFUND_PENDING',
      'A refund for this order is already awaiting approval.',
    );
  let id;
  try {
    [id] = await db('refund_requests').insert({
      transaction_id: t.id,
      vtpass_transaction_id: v?.id || null,
      amount: t.total,
      note: note.slice(0, 255),
      status: 'pending',
      pending_key: t.id,
      requested_by: actor.id,
    });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY')
      throw new HttpError(
        409,
        'REFUND_PENDING',
        'A refund for this order is already awaiting approval.',
      );
    throw err;
  }
  notifyStaff(
    db,
    'refunds.approve',
    {
      type: 'staff.refund_request',
      title: `Refund for ${t.reference} waiting for approval`,
      body: note.slice(0, 500),
      link: '/admin/transactions/refunds',
    },
    { except: actor.id },
  );
  return { refundRequest: await db('refund_requests').where({ id }).first() };
}

/** Moves the money: the synthetic outcome reuses the exactly-once settlement path. */
async function executeRefund(db, { t, v, note }, actor) {
  const description = `Refunded by staff: ${note || 'reconciliation'}`.slice(0, 200);
  const synthetic = {
    code: t.status === 'successful' ? '040' : '016',
    response_description: description,
  };
  await applyOutcome(db, t.id, synthetic, { source: 'admin', actorId: actor.id });
  const mark = { resolved_by: actor.id, resolved_at: new Date() };
  if (v)
    await db('vtpass_transactions')
      .where({ id: v.id })
      .update({ resolution: 'refunded', resolution_note: note?.slice(0, 255) || null, ...mark });
  else
    await db('reconciliation_items')
      .insert({
        transaction_id: t.id,
        resolution: 'refunded',
        note: note?.slice(0, 255) || null,
        ...mark,
      })
      .onConflict('transaction_id')
      .merge(['resolution', 'note', 'resolved_by', 'resolved_at']);
}

/**
 * Checker step. Locks the request row so two approvers can't both act, refuses the
 * requester's own request, and moves money only on approve.
 */
export async function decideRefund(db, id, { approve, note }, actor) {
  const claimed = await db.transaction(async (trx) => {
    const r = await trx('refund_requests').where({ id }).forUpdate().first();
    if (!r) throw new HttpError(404, 'NOT_FOUND', 'Refund request not found.');
    if (r.status !== 'pending')
      throw new HttpError(409, 'ALREADY_DECIDED', `This request was already ${r.status}.`);
    if (Number(r.requested_by) === Number(actor.id))
      throw new HttpError(
        403,
        'MAKER_CHECKER',
        'A different staff member must approve your own request.',
      );
    await trx('refund_requests')
      .where({ id })
      .update({
        status: approve ? 'approved' : 'rejected',
        pending_key: null,
        decided_by: actor.id,
        decided_at: new Date(),
        decision_note: note?.slice(0, 255) || null,
      });
    return r;
  });
  if (approve) {
    const t = await db('transactions').where({ id: claimed.transaction_id }).first();
    const v = claimed.vtpass_transaction_id
      ? await db('vtpass_transactions').where({ id: claimed.vtpass_transaction_id }).first()
      : null;
    // The order may have settled as failed (and been refunded) while waiting.
    if (REFUNDABLE.includes(t.status)) await executeRefund(db, { t, v, note: claimed.note }, actor);
  }
  return {
    refundRequest: await db('refund_requests').where({ id }).first(),
    transaction: await db('transactions').where({ id: claimed.transaction_id }).first(),
  };
}

export async function listRefundRequests(db, { status = 'pending', page = 1, perPage = 25 } = {}) {
  const base = db('refund_requests as r').join('transactions as t', 't.id', 'r.transaction_id');
  if (status !== 'all') base.where('r.status', status);
  const [{ total }] = await base.clone().count({ total: '*' });
  const rows = await base
    .clone()
    .leftJoin('services as s', 's.id', 't.service_id')
    .leftJoin('users as m', 'm.id', 'r.requested_by')
    .leftJoin('users as c', 'c.id', 'r.decided_by')
    .select(
      'r.*',
      't.reference',
      't.status as transaction_status',
      't.beneficiary',
      's.name as service_name',
      'm.email as requested_by_email',
      'c.email as decided_by_email',
    )
    .orderBy('r.created_at', 'desc')
    .orderBy('r.id', 'desc')
    .limit(perPage)
    .offset((page - 1) * perPage);
  return { data: rows, total: Number(total), page, perPage };
}

export async function overview(db, { refresh = false } = {}) {
  let balance = null;
  let error = null;
  let latest = await db('vtpass_balance_snapshots').orderBy('id', 'desc').first();
  if (refresh || !latest || Date.now() - new Date(latest.created_at).getTime() > 15 * 60_000) {
    try {
      balance = await snapshotBalance(db, 'manual');
      latest = await db('vtpass_balance_snapshots').orderBy('id', 'desc').first();
    } catch (err) {
      error = err.message;
      logger.warn({ err: err.message }, 'vtpass balance failed');
    }
  }
  balance ??= latest ? Number(latest.balance) : null;
  const since = (ms) => new Date(Date.now() - ms);
  const spent = async (from) => {
    const [r] = await db('transactions')
      .where({ status: 'successful' })
      .where('completed_at', '>=', from)
      .sum({ cost: 'cost', commission: 'commission', profit: 'profit', sales: 'total' })
      .count({ n: '*' });
    return {
      cost: Number(r.cost || 0),
      commission: Number(r.commission || 0),
      profit: Number(r.profit || 0),
      sales: Number(r.sales || 0),
      count: Number(r.n),
    };
  };
  const d = lagosStamp();
  const startOfLagosDay = new Date(
    `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T00:00:00+01:00`,
  );
  const [{ wallets }] = await db('wallets').sum({ wallets: 'balance' });
  const [{ commission }] = await db('transactions')
    .where({ status: 'successful' })
    .sum({ commission: 'commission' });
  const trend = await db('vtpass_balance_snapshots')
    .where('created_at', '>=', since(7 * 864e5))
    .orderBy('id')
    .select('balance', 'created_at');
  const { floatWarningRatio } = await getSetting(db, 'vtpass.float');
  const totalWallets = Number(wallets || 0);
  const coverage = balance != null && totalWallets > 0 ? balance / totalWallets : null;
  return {
    balance,
    refreshedAt: latest?.created_at || null,
    error,
    spent: {
      today: await spent(startOfLagosDay),
      week: await spent(since(7 * 864e5)),
      month: await spent(since(30 * 864e5)),
    },
    commissionTotal: Number(commission || 0),
    walletsTotal: totalWallets,
    floatCoverage: coverage,
    floatWarning: coverage != null && coverage < floatWarningRatio,
    floatWarningRatio,
    trend: trend.map((t) => ({ balance: Number(t.balance), at: t.created_at })),
  };
}
