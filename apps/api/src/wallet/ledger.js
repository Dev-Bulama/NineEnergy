import crypto from 'node:crypto';
import { HttpError } from '../lib/errors.js';

/**
 * Double-entry ledger.
 *
 * - A journal (ledger_transactions row) has ≥ 2 entries whose signed amounts sum to zero.
 * - An account's balance = SUM(entries.amount). User wallets are positive (money we owe the
 *   customer); system accounts are their counterparties.
 * - Every posting happens inside a DB transaction that locks the affected wallet rows
 *   (SELECT … FOR UPDATE, in a fixed order to avoid deadlocks) and updates the cached
 *   wallets.balance in the same transaction.
 * - One journal per (source_type, source_id, type): re-posting the same event is a no-op,
 *   which makes webhook retries and double clicks safe.
 */

export const SYSTEM_ACCOUNTS = {
  gatewayPaystack: { code: 'system:gateway:paystack', name: 'Paystack clearing' },
  feeIncome: { code: 'system:fee_income', name: 'Funding fee income' },
  manualAdjustments: { code: 'system:manual_adjustments', name: 'Manual adjustments' },
  providerVtpass: { code: 'system:provider:vtpass', name: 'VTpass float' },
  promotions: { code: 'system:promotions', name: 'Bonuses, cashback and referrals' },
  salesPending: { code: 'system:sales:pending', name: 'Purchases awaiting provider confirmation' },
  payoutsPending: { code: 'system:payouts:pending', name: 'Withdrawals awaiting payout' },
  payoutsPaid: { code: 'system:payouts:paid', name: 'Withdrawals paid to bank accounts' },
  withdrawalFees: { code: 'system:withdrawal_fees', name: 'Withdrawal fee income' },
  salesRevenue: { code: 'system:sales:revenue', name: 'Sales margin (charged − provider cost)' },
};

export async function systemAccountId(trx, key) {
  const { code, name } = SYSTEM_ACCOUNTS[key];
  const row = await trx('ledger_accounts').where({ code }).first('id');
  if (row) return row.id;
  await trx('ledger_accounts').insert({ code, name, kind: 'system' }).onConflict('code').ignore();
  return (await trx('ledger_accounts').where({ code }).first('id')).id;
}

/** Create the user's wallet (and its ledger account) if missing. Idempotent. */
export async function ensureWallet(db, userId) {
  const existing = await db('wallets').where({ user_id: userId }).first();
  if (existing) return existing;
  const code = `wallet:${userId}`;
  await db('ledger_accounts')
    .insert({ code, kind: 'user_wallet', name: `Wallet of user ${userId}` })
    .onConflict('code')
    .ignore();
  const account = await db('ledger_accounts').where({ code }).first('id');
  await db('wallets')
    .insert({ user_id: userId, account_id: account.id })
    .onConflict('user_id')
    .ignore();
  return db('wallets').where({ user_id: userId }).first();
}

export const newReference = (prefix) =>
  `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

/**
 * Post a balanced journal.
 * @param {import('knex').Knex.Transaction} trx  must be an open transaction
 * @param {{ type, description, sourceType, sourceId, createdBy?, reference?,
 *           lines: Array<{ accountId:number, amount:number }>,
 *           allowNegativeWallets?: boolean }} journal
 * @returns {Promise<{ id:number, reference:string, duplicate:boolean }>}
 */
export async function postJournal(trx, journal) {
  const {
    type,
    description,
    sourceType,
    sourceId,
    createdBy = null,
    lines,
    allowNegativeWallets = false,
    // Posting time for imported history (demo data). Live postings always use now.
    at = null,
  } = journal;
  if (!trx.isTransaction) throw new Error('postJournal requires a transaction');
  if (!Array.isArray(lines) || lines.length < 2)
    throw new Error('A journal needs at least two lines');
  for (const l of lines) {
    if (!Number.isSafeInteger(l.amount) || l.amount === 0)
      throw new Error(`Invalid line amount ${l.amount}`);
  }
  const sum = lines.reduce((s, l) => s + l.amount, 0);
  if (sum !== 0) throw new Error(`Unbalanced journal (sum ${sum})`);

  const existing = await trx('ledger_transactions')
    .where({ source_type: sourceType, source_id: sourceId, type })
    .first('id', 'reference');
  if (existing) return { id: Number(existing.id), reference: existing.reference, duplicate: true };

  // Lock affected wallets in id order, then compute running balances.
  const accountIds = [...new Set(lines.map((l) => l.accountId))].sort((a, b) => a - b);
  const wallets = await trx('wallets')
    .whereIn('account_id', accountIds)
    .orderBy('id')
    .forUpdate()
    .select('id', 'account_id', 'balance', 'status');
  const byAccount = Object.fromEntries(
    wallets.map((w) => [w.account_id, { ...w, balance: Number(w.balance) }]),
  );

  const reference = journal.reference || newReference('LGR');
  const [txId] = await trx('ledger_transactions').insert({
    reference,
    type,
    description: description.slice(0, 255),
    source_type: sourceType,
    source_id: sourceId,
    created_by: createdBy,
    ...(at ? { created_at: at } : {}),
  });

  const running = {};
  for (const id of accountIds) {
    if (byAccount[id]) running[id] = byAccount[id].balance;
    else {
      const [{ bal }] = await trx('ledger_entries')
        .where({ account_id: id })
        .sum({ bal: 'amount' });
      running[id] = Number(bal || 0);
    }
  }
  const rows = lines.map((l) => {
    running[l.accountId] += l.amount;
    return {
      ledger_transaction_id: txId,
      account_id: l.accountId,
      amount: l.amount,
      balance_after: running[l.accountId],
      ...(at ? { created_at: at } : {}),
    };
  });

  for (const w of wallets) {
    const next = running[w.account_id];
    const decreasing = next < Number(w.balance);
    if (decreasing && w.status === 'frozen')
      throw new HttpError(423, 'WALLET_FROZEN', 'This wallet is frozen. Contact support.');
    if (next < 0 && !allowNegativeWallets)
      throw new HttpError(409, 'INSUFFICIENT_FUNDS', 'Insufficient wallet balance.');
  }
  await trx('ledger_entries').insert(rows);
  for (const w of wallets) {
    await trx('wallets').where({ id: w.id }).update({ balance: running[w.account_id] });
  }
  return { id: Number(txId), reference, duplicate: false };
}

/**
 * Integrity check (run daily + on demand): every journal balances, and every wallet's cached
 * balance equals the sum of its entries.
 * @returns {Promise<{ ok:boolean, unbalancedJournals:Array, walletMismatches:Array, checkedWallets:number }>}
 */
export async function checkLedgerIntegrity(db) {
  const unbalancedJournals = await db('ledger_entries')
    .groupBy('ledger_transaction_id')
    .havingRaw('SUM(amount) <> 0 OR COUNT(*) < 2')
    .select(
      'ledger_transaction_id',
      db.raw('SUM(amount) as sum'),
      db.raw('COUNT(*) as line_count'),
    );
  const walletMismatches = await db('wallets as w')
    .leftJoin(
      db('ledger_entries')
        .groupBy('account_id')
        .select('account_id', db.raw('SUM(amount) as total'))
        .as('e'),
      'e.account_id',
      'w.account_id',
    )
    .whereRaw('w.balance <> COALESCE(e.total, 0)')
    .select(
      'w.id as walletId',
      'w.user_id as userId',
      'w.balance as cached',
      db.raw('COALESCE(e.total, 0) as ledger'),
    );
  const [{ n }] = await db('wallets').count({ n: '*' });
  return {
    ok: unbalancedJournals.length === 0 && walletMismatches.length === 0,
    unbalancedJournals,
    walletMismatches,
    checkedWallets: Number(n),
  };
}
