import crypto from 'node:crypto';
import { normalizeNgPhone } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { parseCsv } from '../lib/csv.js';
import { logger } from '../lib/logger.js';
import { hashSecret } from '../lib/passwords.js';
import { createUser } from '../auth/users.js';

/**
 * Bring customers over from the old app's export (Admin › Users › Import).
 *
 * The file is checked first (preview): nothing is created until an admin confirms. Each new
 * account is marked `claim_required`: the customer confirms by a code sent to their email,
 * then chooses a password. Wallet balances in the file are shown but never credited here.
 */

const HEADERS = {
  name: ['full name', 'name', 'customer name', 'customer'],
  firstName: ['first name', 'firstname', 'first_name'],
  lastName: ['last name', 'lastname', 'last_name', 'surname'],
  email: ['email', 'email address', 'e-mail'],
  phone: ['phone', 'phone number', 'mobile', 'mobile number', 'telephone', 'phone_number'],
  orders: ['orders', 'order count', 'total orders'],
  balance: ['wallet balance', 'balance', 'wallet'],
  status: ['status', 'account status'],
};
const MAX_ROWS = 50_000;
const STALE_MS = 3 * 60_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const bad = (message) =>
  new HttpError(422, 'VALIDATION_ERROR', message, { fields: { file: message } });

function columns(header) {
  const norm = header.map((h) => h.toLowerCase().replace(/\s+/g, ' ').trim());
  const col = {};
  for (const [key, names] of Object.entries(HEADERS)) {
    const i = norm.findIndex((h) => names.includes(h));
    if (i >= 0) col[key] = i;
  }
  return col;
}

/** "₦1,250.50" → 125050 kobo; anything unreadable → 0. */
function toKobo(v) {
  const n = Number(String(v || '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function splitName(full) {
  const parts = String(full || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  return { first: (parts[0] || '').slice(0, 80), last: parts.slice(1).join(' ').slice(0, 80) };
}

/** Read the file and decide what happens to every row. */
export async function previewImport(db, { filename, csv }, actorId) {
  const rows = parseCsv(csv);
  if (rows.length < 2) throw bad('The file has no customers in it.');
  const col = columns(rows[0]);
  if (col.email == null) throw bad('We couldn’t find an “Email” column in the file.');
  if (col.name == null && col.firstName == null)
    throw bad('We couldn’t find a name column (“Full Name”, or “First Name” and “Last Name”).');
  if (rows.length - 1 > MAX_ROWS)
    throw bad(`Import up to ${MAX_ROWS.toLocaleString()} customers at a time.`);

  const body = rows.slice(1);
  const emails = body
    .map((r) =>
      String(r[col.email] || '')
        .trim()
        .toLowerCase(),
    )
    .filter(Boolean);
  const existingEmails = new Set();
  for (let i = 0; i < emails.length; i += 1000) {
    const found = await db('users')
      .whereIn('email', emails.slice(i, i + 1000))
      .pluck('email');
    found.forEach((e) => existingEmails.add(e.toLowerCase()));
  }
  const phones = body.map((r) => normalizeNgPhone(String(r[col.phone] ?? ''))).filter(Boolean);
  const existingPhones = new Set();
  for (let i = 0; i < phones.length; i += 1000)
    (
      await db('users')
        .whereIn('phone', phones.slice(i, i + 1000))
        .pluck('phone')
    ).forEach((p) => existingPhones.add(p));

  const seenEmail = new Set();
  const seenPhone = new Set();
  const out = body.map((r, i) => {
    const email = String(r[col.email] || '')
      .trim()
      .toLowerCase();
    const name =
      col.name != null
        ? splitName(r[col.name])
        : {
            first: String(r[col.firstName] || '')
              .trim()
              .slice(0, 80),
            last: String(r[col.lastName] ?? '')
              .trim()
              .slice(0, 80),
          };
    const phoneRaw = col.phone != null ? String(r[col.phone] || '').trim() : '';
    let phone = normalizeNgPhone(phoneRaw);
    const row = {
      line: i + 2,
      firstName: name.first,
      lastName: name.last,
      email,
      phoneRaw: phoneRaw.slice(0, 40),
      phone: null,
      orders: col.orders != null ? Number(String(r[col.orders]).replace(/\D/g, '')) || 0 : 0,
      balance: col.balance != null ? toKobo(r[col.balance]) : 0,
      status:
        col.status != null
          ? String(r[col.status] || '')
              .trim()
              .toLowerCase()
              .slice(0, 30)
          : '',
      outcome: 'new',
      warnings: [],
    };
    if (!email || !EMAIL_RE.test(email) || email.length > 190) row.outcome = 'invalid_email';
    else if (seenEmail.has(email)) row.outcome = 'duplicate';
    else if (existingEmails.has(email)) row.outcome = 'exists';
    if (row.outcome !== 'new') return row;
    seenEmail.add(email);
    // Nobody is left out for a missing name: they can fix it in their profile.
    if (!row.firstName) {
      row.firstName = 'Customer';
      row.warnings.push('no_name');
    }
    if (!phone) {
      if (phoneRaw) row.warnings.push('phone_invalid');
      else row.warnings.push('phone_missing');
    } else if (existingPhones.has(phone) || seenPhone.has(phone)) {
      row.warnings.push('phone_taken');
      phone = null;
    }
    if (phone) seenPhone.add(phone);
    row.phone = phone;
    if (row.status && row.status !== 'active') row.warnings.push('inactive');
    if (row.balance > 0) row.warnings.push('balance');
    return row;
  });

  const count = (fn) => out.filter(fn).length;
  const isNew = (r) => r.outcome === 'new';
  const summary = {
    total: out.length,
    new: count(isNew),
    exists: count((r) => r.outcome === 'exists'),
    duplicate: count((r) => r.outcome === 'duplicate'),
    invalid: count((r) => r.outcome === 'invalid_email'),
    noPhone: count((r) => isNew(r) && !r.phone),
    inactive: count((r) => isNew(r) && r.warnings.includes('inactive')),
    withOrders: count((r) => isNew(r) && r.orders > 0),
    withBalance: count((r) => isNew(r) && r.balance > 0),
    balanceTotal: out.filter(isNew).reduce((s, r) => s + r.balance, 0),
    columns: Object.keys(col),
  };
  const [id] = await db('user_import_runs').insert({
    created_by: actorId,
    filename: String(filename || 'customers.csv').slice(0, 200),
    rows: JSON.stringify(out),
    summary: JSON.stringify(summary),
  });
  return getImport(db, id, { sample: 50 });
}

export async function getImport(db, id, { sample = 0 } = {}) {
  const run = await db('user_import_runs').where({ id }).first();
  if (!run) throw new HttpError(404, 'NOT_FOUND', 'Import not found.');
  const rows = parseJson(run.rows, []);
  const claimed =
    run.status === 'preview'
      ? 0
      : Number(
          (
            await db('users').where({ import_run_id: id, claim_required: false }).count({ n: '*' })
          )[0].n,
        );
  return {
    id: run.id,
    filename: run.filename,
    status: run.status,
    summary: parseJson(run.summary, {}),
    created: run.created_count,
    claimed,
    // The server stopped mid-way (a restart): confirming again carries on.
    stalled:
      run.status === 'importing' && Date.now() - new Date(run.updated_at).getTime() > STALE_MS,
    importedAt: run.imported_at,
    createdAt: run.created_at,
    // Problems first, then the rest, so the admin sees what needs a look.
    sample: sample
      ? [...rows]
          .sort(
            (a, b) =>
              (b.outcome !== 'new') - (a.outcome !== 'new') ||
              b.warnings.length - a.warnings.length,
          )
          .slice(0, sample)
      : undefined,
  };
}

export async function listImports(db) {
  const runs = await db('user_import_runs')
    .whereNot({ status: 'discarded' })
    .orderBy('id', 'desc')
    .limit(20)
    .select('id');
  return Promise.all(runs.map((r) => getImport(db, r.id)));
}

export async function discardImport(db, id) {
  const run = await db('user_import_runs').where({ id }).first();
  if (!run) throw new HttpError(404, 'NOT_FOUND', 'Import not found.');
  if (run.status !== 'preview')
    throw new HttpError(409, 'ALREADY_IMPORTED', 'This file has already been imported.');
  await db('user_import_runs').where({ id }).update({ status: 'discarded', rows: '[]' });
}

/**
 * Create the accounts. Runs in the background (a big file takes minutes): the page polls
 * the run. If the server restarted mid-way, confirming again carries on: emails that exist
 * by then are skipped, so nobody is created twice and nobody is left out.
 */
export async function confirmImport(db, id) {
  const run = await db('user_import_runs').where({ id }).first();
  if (!run) throw new HttpError(404, 'NOT_FOUND', 'Import not found.');
  if (run.status === 'imported' || run.status === 'discarded')
    throw new HttpError(409, 'ALREADY_IMPORTED', 'This file has already been imported.');
  const stalled =
    run.status === 'importing' && Date.now() - new Date(run.updated_at).getTime() > STALE_MS;
  if (run.status === 'importing' && !stalled)
    throw new HttpError(409, 'ALREADY_IMPORTING', 'This import is already running.');
  const claimed = await db('user_import_runs')
    .where({ id, status: run.status, updated_at: run.updated_at })
    .update({ status: 'importing', updated_at: db.fn.now() });
  if (!claimed) throw new HttpError(409, 'ALREADY_IMPORTING', 'This import is already running.');
  const job = runImport(db, run).catch(async (err) => {
    logger.error({ err: err.message, run: id }, 'customer import failed');
    // Back to "importing" but stale, so the admin can carry on.
    await db('user_import_runs')
      .where({ id })
      .update({ updated_at: new Date(Date.now() - STALE_MS - 1000) });
  });
  return { job };
}

/** Rows that could not be added (no valid email), for the admin to fix and upload again. */
export async function skippedRows(db, id) {
  const run = await db('user_import_runs').where({ id }).first();
  if (!run) throw new HttpError(404, 'NOT_FOUND', 'Import not found.');
  return parseJson(run.rows, []).filter((r) => r.outcome === 'invalid_email');
}

async function runImport(db, run) {
  // Everyone new in the file, active or inactive.
  const rows = parseJson(run.rows, []).filter((r) => r.outcome === 'new');
  // Nobody can know this password; the account is reached only through "Welcome back".
  const passwordHash = await hashSecret(crypto.randomBytes(32).toString('base64url'));
  let created = run.created_count || 0;
  for (const r of rows) {
    if (await db('users').where({ email: r.email }).first('id')) continue;
    const phone =
      r.phone && !(await db('users').where({ phone: r.phone }).first('id')) ? r.phone : null;
    await createUser(db, {
      firstName: r.firstName,
      lastName: r.lastName,
      email: r.email,
      phone,
      passwordHash,
      extra: {
        claim_required: true,
        import_run_id: run.id,
        terms_accepted_at: null, // accepted when they confirm the account
        legacy: JSON.stringify({
          orders: r.orders,
          status: r.status || null,
          balance: r.balance,
          phone: r.phoneRaw || null,
        }),
      },
    });
    created += 1;
    if (created % 50 === 0)
      await db('user_import_runs')
        .where({ id: run.id })
        .update({ created_count: created, updated_at: db.fn.now() });
  }
  // Counted from the accounts themselves, so a resumed import reports the true total.
  const [{ n }] = await db('users').where({ import_run_id: run.id }).count({ n: '*' });
  created = Number(n);
  await db('user_import_runs')
    .where({ id: run.id })
    .update({ status: 'imported', created_count: created, imported_at: db.fn.now() });
  return created;
}
