import { listFundings, listAdjustments, ledgerJournals, walletReconciliation } from './wallets.js';
import { listWithdrawals } from '../wallet/withdrawals.js';

/**
 * Admin › Wallets downloads: one per tab, with that tab's filters, every page (up to MAX rows).
 * Amounts are naira numbers so Excel can add them up; times are ISO (UTC).
 */
export const MAX_ROWS = 50_000;
const naira = (k) => (k == null ? null : Math.round(Number(k)) / 100);
const iso = (d) => (d ? new Date(d).toISOString() : '');

async function wallets(db) {
  const rows = await db('wallets as w')
    .join('users as u', 'u.id', 'w.user_id')
    .orderBy('w.balance', 'desc')
    .orderBy('w.id')
    .limit(MAX_ROWS)
    .select(
      'u.customer_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'u.phone',
      'w.balance',
      'w.status',
      'w.updated_at',
    );
  return {
    sheet: 'Customer wallets',
    header: ['Customer ID', 'Name', 'Email', 'Phone', 'Balance (NGN)', 'Status', 'Last change'],
    rows: rows.map((r) => [
      r.customer_id,
      `${r.first_name} ${r.last_name}`.trim(),
      r.email,
      r.phone,
      naira(r.balance),
      r.status,
      iso(r.updated_at),
    ]),
  };
}

async function fundings(db, f) {
  const { items } = await listFundings(db, { ...f, page: 1, pageSize: MAX_ROWS });
  return {
    sheet: 'Fundings',
    header: [
      'Reference',
      'Customer',
      'Email',
      'Channel',
      'Method',
      'Amount (NGN)',
      'Fee (NGN)',
      'Paid (NGN)',
      'Status',
      'Gateway reference',
      'Failure reason',
      'Created',
      'Paid at',
    ],
    rows: items.map((r) => [
      r.reference,
      r.user.name,
      r.user.email,
      r.channel === 'virtual_account' ? 'Bank transfer' : 'Card checkout',
      r.method,
      naira(r.amount),
      naira(r.fee),
      naira(r.gross),
      r.status,
      r.gatewayReference,
      r.failureReason,
      iso(r.createdAt),
      iso(r.paidAt),
    ]),
  };
}

async function adjustments(db, f) {
  const { items } = await listAdjustments(db, { ...f, page: 1, pageSize: MAX_ROWS });
  return {
    sheet: 'Adjustments',
    header: [
      'ID',
      'Customer',
      'Email',
      'Direction',
      'Amount (NGN)',
      'Reason',
      'Status',
      'Requested by',
      'Decided by',
      'Decision note',
      'Requested',
      'Decided',
    ],
    rows: items.map((a) => [
      a.id,
      a.user.name,
      a.user.email,
      a.direction,
      naira(a.amount),
      a.reason,
      a.status,
      a.requestedBy,
      a.decidedBy,
      a.decisionNote,
      iso(a.createdAt),
      iso(a.decidedAt),
    ]),
  };
}

async function withdrawals(db, f) {
  const { items } = await listWithdrawals(db, { ...f, page: 1, pageSize: MAX_ROWS });
  return {
    sheet: 'Withdrawals',
    header: [
      'Reference',
      'Customer',
      'Email',
      'Amount (NGN)',
      'Fee (NGN)',
      'Bank',
      'Account number',
      'Account name',
      'Status',
      'Bank reference',
      'Requested',
      'Paid',
    ],
    rows: items.map((w) => [
      w.id,
      w.user.name,
      w.user.email,
      naira(w.amount),
      naira(w.fee),
      w.bankName,
      w.accountNumber,
      w.accountName,
      w.status,
      w.bankReference,
      iso(w.createdAt),
      iso(w.paidAt),
    ]),
  };
}

/** One row per ledger entry (journals have two or more), so debits and credits add up. */
async function ledger(db, f) {
  const { items } = await ledgerJournals(db, { ...f, page: 1, pageSize: MAX_ROWS });
  return {
    sheet: 'Ledger',
    header: [
      'Journal',
      'Type',
      'Description',
      'Account',
      'Account code',
      'Amount (NGN)',
      'Balance after (NGN)',
      'Time',
    ],
    rows: items.flatMap((j) =>
      j.entries.map((e) => [
        j.reference,
        j.type,
        j.description,
        e.account,
        e.accountCode,
        naira(e.amount),
        naira(e.balanceAfter),
        iso(j.createdAt),
      ]),
    ),
  };
}

async function reconciliation(db, { from, to }) {
  const r = await walletReconciliation(db, { from, to });
  return {
    sheet: 'Reconciliation',
    header: ['Line', 'Entries', 'Credits (NGN)', 'Debits (NGN)', 'Net (NGN)'],
    rows: [
      ['Opening balance', null, null, null, naira(r.opening)],
      ...r.movements.map((m) => [m.type, m.count, naira(m.credits), naira(m.debits), naira(m.net)]),
      ['Closing balance', null, null, null, naira(r.closing)],
      ['Balanced', null, null, null, r.balanced ? 'yes' : 'NO'],
    ],
  };
}

export const WALLET_EXPORTS = {
  overview: wallets,
  fundings,
  adjustments,
  withdrawals,
  ledger,
  reconciliation,
};
