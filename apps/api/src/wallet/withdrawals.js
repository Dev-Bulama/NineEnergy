import { z } from 'zod';
import { formatNaira } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { getSetting } from '../services/settings.js';
import { paystack } from '../integrations/paystack.js';
import { verifyPin } from '../auth/pin.js';
import { notifyLater } from '../notifications/index.js';
import { ensureWallet, newReference, postJournal, systemAccountId } from './ledger.js';
import { notifyStaff } from '../admin/workQueue.js';

/**
 * Withdrawals of earnings to a Nigerian bank account.
 *
 * Only what a customer earned can leave: referral rewards and cashback (less cashback taken
 * back), minus what they already asked to withdraw. Money they paid in stays for purchases,
 * so a stolen card can't be turned into a bank transfer.
 *
 * Money moves through the ledger at every step:
 *  request:  wallet −(amount + fee) → payouts pending +amount, withdrawal fees +fee
 *  paid:     payouts pending −amount → payouts paid +amount
 *  rejected / failed: the request's lines reversed, so the wallet gets everything back.
 */

const EARNING_TYPES = ['cashback', 'cashback_reversal', 'referral'];
const ACTIVE = ['pending', 'processing', 'paid'];

const bad = (field, message) =>
  new HttpError(422, 'VALIDATION_ERROR', message, { fields: { [field]: message } });

export async function withdrawalSettings(db) {
  return getSetting(db, 'withdrawals');
}

/** What this customer can withdraw now (kobo), and how it is made up. */
export async function withdrawable(db, userId) {
  const wallet = await ensureWallet(db, userId);
  const [{ earned }] = await db('ledger_entries as e')
    .join('ledger_transactions as t', 't.id', 'e.ledger_transaction_id')
    .where('e.account_id', wallet.account_id)
    .whereIn('t.type', EARNING_TYPES)
    .sum({ earned: 'e.amount' });
  const [{ used }] = await db('withdrawals')
    .where({ user_id: userId })
    .whereIn('status', ACTIVE)
    .sum({ used: db.raw('amount + fee') });
  const balance = Number(
    (await db('wallets').where({ user_id: userId }).first('balance'))?.balance || 0,
  );
  const earnings = Math.max(0, Number(earned || 0) - Number(used || 0));
  return {
    earned: Number(earned || 0),
    withdrawn: Number(used || 0),
    balance,
    available: Math.min(earnings, balance),
  };
}

// Bank list: changes rarely, so it is cached for 12 hours.
let banksCache = { at: 0, items: [] };
export async function listBanks(db) {
  if (banksCache.items.length && Date.now() - banksCache.at < 12 * 3600_000)
    return banksCache.items;
  const ps = await paystack(db);
  const rows = await ps.banks();
  const seen = new Set();
  const items = (rows || [])
    .filter((b) => b.active !== false && b.code && !seen.has(b.code) && seen.add(b.code))
    .map((b) => ({ code: String(b.code), name: String(b.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  banksCache = { at: Date.now(), items };
  return items;
}
export const _resetBanksCache = () => {
  banksCache = { at: 0, items: [] };
};

const accountSchema = z.object({
  bankCode: z.string().trim().min(2).max(20),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{10}$/, 'Enter the 10-digit account number'),
});

/** Look up the account name, so the customer can see the money goes to the right person. */
export async function resolveAccount(db, input) {
  const { bankCode, accountNumber } = accountSchema.parse(input);
  const bank = (await listBanks(db)).find((b) => b.code === bankCode);
  if (!bank) throw bad('bankCode', 'Choose your bank');
  const ps = await paystack(db);
  try {
    const r = await ps.resolveAccount(accountNumber, bankCode);
    return { bankCode, bankName: bank.name, accountNumber, accountName: String(r.account_name) };
  } catch (err) {
    if (err.code === 'GATEWAY_ERROR')
      throw bad('accountNumber', 'We couldn’t find that account. Check the number and the bank.');
    throw err;
  }
}

const requestSchema = accountSchema.extend({
  amount: z.coerce.number().int().positive('Enter an amount'),
  pin: z.string().regex(/^\d{4}$/, 'Enter your 4-digit PIN'),
});

export async function requestWithdrawal(db, user, input) {
  const cfg = await withdrawalSettings(db);
  if (!cfg.enabled)
    throw new HttpError(404, 'NOT_FOUND', 'Withdrawals aren’t available right now.');
  const body = requestSchema.parse(input);
  const fee = Number(cfg.fee);
  if (body.amount < Number(cfg.min))
    throw bad('amount', `The smallest withdrawal is ${formatNaira(cfg.min)}`);
  await verifyPin(db, user.id, body.pin);
  const account = await resolveAccount(db, body);

  const wallet = await ensureWallet(db, user.id);
  const reference = newReference('WDR');
  let id;
  await db.transaction(async (trx) => {
    // One request at a time per customer, so two can't spend the same earnings.
    await trx('users').where({ id: user.id }).forUpdate().first('id');
    const { available } = await withdrawable(trx, user.id);
    if (body.amount + fee > available)
      throw bad(
        'amount',
        available > fee
          ? `You can withdraw up to ${formatNaira(available - fee)} (after the ${formatNaira(fee)} fee)`
          : 'You don’t have earnings to withdraw yet',
      );
    const [{ today }] = await trx('withdrawals')
      .where({ user_id: user.id })
      .whereIn('status', ACTIVE)
      .where('created_at', '>', new Date(Date.now() - 24 * 3600_000))
      .sum({ today: 'amount' });
    if (Number(today || 0) + body.amount > Number(cfg.maxPerDay))
      throw bad('amount', `You can withdraw up to ${formatNaira(cfg.maxPerDay)} a day`);
    [id] = await trx('withdrawals').insert({
      reference,
      user_id: user.id,
      amount: body.amount,
      fee,
      bank_code: account.bankCode,
      bank_name: account.bankName.slice(0, 120),
      account_number: account.accountNumber,
      account_name: account.accountName.slice(0, 150),
    });
    const lines = [
      { accountId: wallet.account_id, amount: -(body.amount + fee) },
      { accountId: await systemAccountId(trx, 'payoutsPending'), amount: body.amount },
    ];
    if (fee) lines.push({ accountId: await systemAccountId(trx, 'withdrawalFees'), amount: fee });
    await postJournal(trx, {
      type: 'withdrawal',
      description: `Withdrawal ${reference} to ${account.bankName} ${account.accountNumber}`,
      sourceType: 'withdrawal',
      sourceId: id,
      createdBy: user.id,
      lines,
    });
  });
  notifyStaff(db, 'withdrawals.approve', {
    type: 'staff.withdrawal_request',
    title: `Withdrawal ${reference} waiting for approval`,
    body: `${formatNaira(body.amount)} to ${account.bankName}`,
    link: '/admin/wallet',
  });
  return serialize(await db('withdrawals').where({ id }).first());
}

export function serialize(w, { admin = false } = {}) {
  return {
    id: w.reference,
    amount: Number(w.amount),
    fee: Number(w.fee),
    bankName: w.bank_name,
    accountNumber: admin ? w.account_number : `******${w.account_number.slice(-4)}`,
    accountName: w.account_name,
    status: w.status,
    method: w.method,
    note: w.note,
    createdAt: w.created_at,
    paidAt: w.paid_at,
    ...(admin
      ? {
          bankCode: w.bank_code,
          bankReference: w.bank_reference,
          transferCode: w.transfer_code,
          reviewedAt: w.reviewed_at,
        }
      : {}),
  };
}

export async function myWithdrawals(db, userId) {
  const rows = await db('withdrawals').where({ user_id: userId }).orderBy('id', 'desc').limit(50);
  return rows.map((w) => serialize(w));
}

// ── Admin ──────────────────────────────────────────────────────────────────

async function load(trx, reference, { lock = false } = {}) {
  const q = trx('withdrawals').where({ reference });
  const w = await (lock ? q.forUpdate().first() : q.first());
  if (!w) throw new HttpError(404, 'NOT_FOUND', 'Withdrawal not found.');
  return w;
}

/** Give everything back to the wallet (rejected by staff, or the transfer failed). */
async function giveBack(trx, w, status, note, actorId) {
  const wallet = await ensureWallet(trx, w.user_id);
  const lines = [
    { accountId: wallet.account_id, amount: Number(w.amount) + Number(w.fee) },
    { accountId: await systemAccountId(trx, 'payoutsPending'), amount: -Number(w.amount) },
  ];
  if (Number(w.fee))
    lines.push({ accountId: await systemAccountId(trx, 'withdrawalFees'), amount: -Number(w.fee) });
  await postJournal(trx, {
    type: 'withdrawal_reversal',
    description: `Withdrawal ${w.reference} ${status}: returned to wallet`,
    sourceType: 'withdrawal',
    sourceId: w.id,
    createdBy: actorId,
    lines,
  });
  await trx('withdrawals')
    .where({ id: w.id })
    .update({
      status,
      note: note?.slice(0, 255) || null,
      reviewed_by: actorId ?? w.reviewed_by,
      reviewed_at: w.reviewed_at || trx.fn.now(),
    });
}

async function markPaid(trx, w, { method, bankReference = null, actorId = null }) {
  await postJournal(trx, {
    type: 'settlement',
    description: `Withdrawal ${w.reference} paid to ${w.bank_name} ${w.account_number}`,
    sourceType: 'withdrawal',
    sourceId: w.id,
    createdBy: actorId,
    lines: [
      { accountId: await systemAccountId(trx, 'payoutsPending'), amount: -Number(w.amount) },
      { accountId: await systemAccountId(trx, 'payoutsPaid'), amount: Number(w.amount) },
    ],
  });
  await trx('withdrawals')
    .where({ id: w.id })
    .update({
      status: 'paid',
      method,
      bank_reference: bankReference,
      paid_at: trx.fn.now(),
      reviewed_by: actorId ?? w.reviewed_by,
      reviewed_at: w.reviewed_at || trx.fn.now(),
    });
}

function tellCustomer(db, w, status) {
  const money = formatNaira(w.amount);
  const msg = {
    paid: [`${money} sent to your bank`, `Your withdrawal to ${w.bank_name} has been paid.`],
    rejected: [
      'Withdrawal not approved',
      `Your ${money} withdrawal wasn’t approved and the money is back in your wallet.${w.note ? ` Reason: ${w.note}` : ''}`,
    ],
    failed: [
      'Withdrawal couldn’t be sent',
      `The bank transfer of ${money} failed, so the money is back in your wallet.`,
    ],
  }[status];
  if (msg)
    notifyLater(db, w.user_id, {
      category: 'wallet',
      type: `withdrawal.${status}`,
      title: msg[0],
      body: msg[1],
      link: '/app/withdraw',
    });
}

export async function listWithdrawals(db, { status = 'pending', page = 1, pageSize = 25 } = {}) {
  const base = db('withdrawals as w').join('users as u', 'u.id', 'w.user_id');
  if (status !== 'all') base.where('w.status', status);
  const [{ n }] = await base.clone().count({ n: '*' });
  const rows = await base
    .orderBy('w.id', status === 'pending' ? 'asc' : 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .select('w.*', 'u.public_id', 'u.first_name', 'u.last_name', 'u.email');
  return {
    items: rows.map((w) => ({
      ...serialize(w, { admin: true }),
      user: { id: w.public_id, name: `${w.first_name} ${w.last_name}`.trim(), email: w.email },
    })),
    total: Number(n),
  };
}

/** Send by Paystack Transfer. A failure to start the transfer leaves the request pending. */
export async function approveWithdrawal(db, reference, actorId) {
  const w = await load(db, reference);
  if (w.status !== 'pending')
    throw new HttpError(409, 'NOT_PENDING', 'This withdrawal has already been handled.');
  const claimed = await db('withdrawals').where({ id: w.id, status: 'pending' }).update({
    status: 'processing',
    method: 'paystack',
    reviewed_by: actorId,
    reviewed_at: db.fn.now(),
  });
  if (!claimed)
    throw new HttpError(409, 'NOT_PENDING', 'This withdrawal has already been handled.');
  try {
    const ps = await paystack(db);
    const recipient = await ps.createRecipient({
      name: w.account_name,
      account_number: w.account_number,
      bank_code: w.bank_code,
    });
    const t = await ps.transfer({
      amount: Number(w.amount),
      recipient: recipient.recipient_code,
      reference: w.reference.toLowerCase().replace(/[^a-z0-9_-]/g, '-'),
      reason: `The Nine Energy withdrawal ${w.reference}`,
    });
    if (t.status === 'otp')
      throw new HttpError(
        409,
        'TRANSFER_OTP',
        'Paystack is asking for an OTP for transfers. Turn off "Confirm transfers with OTP" in Paystack › Settings › Preferences, or pay this one by hand.',
      );
    await db('withdrawals')
      .where({ id: w.id })
      .update({ transfer_code: t.transfer_code || null });
    if (t.status === 'success') await settleTransfer(db, w.reference, 'success');
    else if (t.status === 'failed') await settleTransfer(db, w.reference, 'failed');
  } catch (err) {
    // Nothing went out: back to pending so it can be retried, paid by hand or rejected.
    await db('withdrawals')
      .where({ id: w.id, status: 'processing' })
      .update({ status: 'pending', method: null, reviewed_by: null, reviewed_at: null });
    throw err;
  }
  return serialize(await load(db, reference), { admin: true });
}

/** Paid outside the app (from the bank app): record the bank's reference. */
export async function markPaidManually(db, reference, { bankReference }, actorId) {
  let w;
  await db.transaction(async (trx) => {
    w = await load(trx, reference, { lock: true });
    if (w.status !== 'pending')
      throw new HttpError(409, 'NOT_PENDING', 'This withdrawal has already been handled.');
    await markPaid(trx, w, {
      method: 'manual',
      bankReference: bankReference.slice(0, 120),
      actorId,
    });
  });
  tellCustomer(db, w, 'paid');
  return serialize(await load(db, reference), { admin: true });
}

export async function rejectWithdrawal(db, reference, { note }, actorId) {
  let w;
  await db.transaction(async (trx) => {
    w = await load(trx, reference, { lock: true });
    if (w.status !== 'pending')
      throw new HttpError(409, 'NOT_PENDING', 'This withdrawal has already been handled.');
    await giveBack(trx, w, 'rejected', note, actorId);
  });
  tellCustomer(db, { ...w, note }, 'rejected');
  return serialize(await load(db, reference), { admin: true });
}

/** Paystack's transfer.success / transfer.failed / transfer.reversed (webhook or approve). */
export async function settleTransfer(db, transferReference, outcome) {
  let w;
  let done = null;
  await db.transaction(async (trx) => {
    w = await trx('withdrawals')
      .whereRaw('LOWER(reference) = ?', [String(transferReference).toLowerCase()])
      .forUpdate()
      .first();
    if (!w || w.status !== 'processing') return;
    if (outcome === 'success') {
      await markPaid(trx, w, { method: 'paystack' });
      done = 'paid';
    } else {
      await giveBack(trx, w, 'failed', 'The bank transfer failed.', null);
      done = 'failed';
    }
  });
  if (done) {
    logger.info({ withdrawal: w.reference, outcome: done }, 'withdrawal settled');
    tellCustomer(db, w, done);
  }
  return done ? { status: done } : { status: 'ignored' };
}
