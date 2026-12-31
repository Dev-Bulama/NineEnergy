import { checkLedgerIntegrity } from '../wallet/ledger.js';
import { lagosMidnight, lagosDate } from './period.js';

/**
 * Admin › Wallets: balances overview, fundings, adjustments (maker-checker lives in
 * wallet/adjustments.js), ledger explorer and the wallet reconciliation report.
 */

const DAY = 86_400_000;
const escapeLike = (q) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
const range = (q, col, { from, to }) => {
  if (from) q.where(col, '>=', lagosMidnight(from));
  if (to) q.where(col, '<', new Date(lagosMidnight(to).getTime() + DAY));
  return q;
};

/**
 * Funding fees charged to customers on successful top-ups (card and bank transfer): today, this
 * month (Lagos time) and all time. Paystack's own charges come out of these.
 */
export async function fundingFees(db) {
  const today = lagosMidnight(lagosDate());
  const month = lagosMidnight(`${lagosDate().slice(0, 8)}01`);
  const [r] = await db('wallet_fundings')
    .where({ status: 'successful' })
    .select(
      db.raw('COALESCE(SUM(fee), 0) as total'),
      db.raw('COALESCE(SUM(CASE WHEN paid_at >= ? THEN fee ELSE 0 END), 0) as month', [month]),
      db.raw('COALESCE(SUM(CASE WHEN paid_at >= ? THEN fee ELSE 0 END), 0) as today', [today]),
      db.raw('SUM(fee > 0) as charged'),
    );
  return {
    today: Number(r.today),
    month: Number(r.month),
    total: Number(r.total),
    payments: Number(r.charged || 0),
  };
}

export async function walletOverview(db) {
  const [w] = await db('wallets').select(
    db.raw('COUNT(*) as n'),
    db.raw('COALESCE(SUM(balance), 0) as total'),
    db.raw('SUM(balance > 0) as funded'),
    db.raw('SUM(balance < 0) as negative'),
    db.raw("SUM(status = 'frozen') as frozen"),
  );
  const system = await db('ledger_accounts as a')
    .leftJoin('ledger_entries as e', 'e.account_id', 'a.id')
    .where('a.kind', 'system')
    .groupBy('a.id', 'a.code', 'a.name')
    .orderBy('a.code')
    .select('a.code', 'a.name', db.raw('COALESCE(SUM(e.amount), 0) as balance'));
  const today = lagosDate();
  const [f] = await range(db('wallet_fundings').where({ status: 'successful' }), 'paid_at', {
    from: today,
    to: today,
  }).select(
    db.raw('COUNT(*) as n'),
    db.raw('COALESCE(SUM(amount), 0) as amount'),
    db.raw('COALESCE(SUM(fee), 0) as fee'),
  );
  const [{ pending }] = await db('manual_adjustments')
    .where({ status: 'pending' })
    .count({ pending: '*' });
  const [{ review }] = await db('wallet_fundings')
    .where({ status: 'review' })
    .count({ review: '*' });
  const [{ waiting }] = await db('withdrawals')
    .where({ status: 'pending' })
    .count({ waiting: '*' });
  return {
    wallets: {
      count: Number(w.n),
      total: Number(w.total),
      funded: Number(w.funded || 0),
      negative: Number(w.negative || 0),
      frozen: Number(w.frozen || 0),
    },
    system: system.map((a) => ({ code: a.code, name: a.name, balance: Number(a.balance) })),
    fundingsToday: { count: Number(f.n), amount: Number(f.amount), fee: Number(f.fee) },
    pendingAdjustments: Number(pending),
    fundingsInReview: Number(review),
    pendingWithdrawals: Number(waiting),
    fees: await fundingFees(db),
  };
}

export async function listFundings(db, f) {
  const { page = 1, pageSize = 25 } = f;
  const q = db('wallet_fundings as w').join('users as u', 'u.id', 'w.user_id');
  if (f.status) q.where('w.status', f.status);
  if (f.channel) q.where('w.channel', f.channel);
  range(q, 'w.created_at', f);
  if (f.q) {
    const like = escapeLike(f.q);
    q.where((x) =>
      x
        .where('w.reference', f.q)
        .orWhere('w.gateway_reference', f.q)
        .orWhere('u.email', 'like', like)
        .orWhereRaw("CONCAT(u.first_name, ' ', u.last_name) LIKE ?", [like]),
    );
  }
  const [sum] = await q
    .clone()
    .select(
      db.raw('COUNT(*) as n'),
      db.raw("COALESCE(SUM(CASE WHEN w.status = 'successful' THEN w.amount END), 0) as credited"),
      db.raw("COALESCE(SUM(CASE WHEN w.status = 'successful' THEN w.fee END), 0) as fees"),
    );
  const rows = await q
    .orderBy('w.id', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .select(
      'w.reference',
      'w.gateway',
      'w.channel',
      'w.amount',
      'w.fee',
      'w.gross',
      'w.status',
      'w.payment_method',
      'w.failure_reason',
      'w.gateway_reference',
      'w.created_at',
      'w.paid_at',
      'u.public_id as user_id',
      'u.first_name',
      'u.last_name',
      'u.email',
    );
  return {
    items: rows.map((r) => ({
      reference: r.reference,
      gateway: r.gateway,
      channel: r.channel,
      method: r.payment_method,
      amount: Number(r.amount),
      fee: Number(r.fee),
      gross: Number(r.gross),
      status: r.status,
      failureReason: r.failure_reason,
      gatewayReference: r.gateway_reference,
      user: { id: r.user_id, name: `${r.first_name} ${r.last_name}`, email: r.email },
      createdAt: r.created_at,
      paidAt: r.paid_at,
    })),
    summary: { count: Number(sum.n), credited: Number(sum.credited), fees: Number(sum.fees) },
    total: Number(sum.n),
    page,
    pageSize,
  };
}

export async function listAdjustments(db, { status, page = 1, pageSize = 25 }) {
  const q = db('manual_adjustments as a')
    .join('users as u', 'u.id', 'a.user_id')
    .join('users as m', 'm.id', 'a.requested_by')
    .leftJoin('users as c', 'c.id', 'a.decided_by');
  if (status) q.where('a.status', status);
  const [{ n }] = await q.clone().count({ n: '*' });
  const rows = await q
    .orderBy('a.id', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .select(
      'a.id',
      'a.direction',
      'a.amount',
      'a.reason',
      'a.status',
      'a.decision_note',
      'a.created_at',
      'a.decided_at',
      'a.requested_by',
      'u.public_id as user_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'm.public_id as maker_id',
      'm.first_name as maker_first',
      'm.last_name as maker_last',
      'c.first_name as checker_first',
      'c.last_name as checker_last',
    );
  return {
    items: rows.map((a) => ({
      id: Number(a.id),
      direction: a.direction,
      amount: Number(a.amount),
      reason: a.reason,
      status: a.status,
      decisionNote: a.decision_note,
      user: { id: a.user_id, name: `${a.first_name} ${a.last_name}`, email: a.email },
      requestedBy: `${a.maker_first} ${a.maker_last}`,
      requestedById: a.maker_id,
      decidedBy: a.checker_first ? `${a.checker_first} ${a.checker_last}` : null,
      createdAt: a.created_at,
      decidedAt: a.decided_at,
    })),
    total: Number(n),
    page,
    pageSize,
  };
}

/** Journals with their entries, newest first. */
export async function ledgerJournals(db, f) {
  const { page = 1, pageSize = 25 } = f;
  const q = db('ledger_transactions as l');
  if (f.type) q.where('l.type', f.type);
  range(q, 'l.created_at', f);
  if (f.q) {
    const like = escapeLike(f.q);
    q.where((x) => x.where('l.reference', f.q).orWhere('l.description', 'like', like));
  }
  if (f.user)
    q.whereIn(
      'l.id',
      db('ledger_entries as e')
        .join('wallets as w', 'w.account_id', 'e.account_id')
        .join('users as u', 'u.id', 'w.user_id')
        .where('u.public_id', f.user)
        .select('e.ledger_transaction_id'),
    );
  const [{ n }] = await q.clone().count({ n: '*' });
  const journals = await q
    .orderBy('l.id', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .select('l.id', 'l.reference', 'l.type', 'l.description', 'l.source_type', 'l.created_at');
  const entries = journals.length
    ? await db('ledger_entries as e')
        .join('ledger_accounts as a', 'a.id', 'e.account_id')
        .leftJoin('wallets as w', 'w.account_id', 'a.id')
        .leftJoin('users as u', 'u.id', 'w.user_id')
        .whereIn(
          'e.ledger_transaction_id',
          journals.map((j) => j.id),
        )
        .orderBy('e.id')
        .select(
          'e.ledger_transaction_id',
          'e.amount',
          'e.balance_after',
          'a.kind',
          'a.name',
          'a.code',
          'u.public_id as user_id',
          'u.first_name',
          'u.last_name',
        )
    : [];
  return {
    items: journals.map((j) => ({
      reference: j.reference,
      type: j.type,
      description: j.description,
      source: j.source_type,
      createdAt: j.created_at,
      entries: entries
        .filter((e) => String(e.ledger_transaction_id) === String(j.id))
        .map((e) => ({
          account:
            e.kind === 'user_wallet' && e.first_name
              ? `${e.first_name} ${e.last_name} (wallet)`
              : e.name,
          accountCode: e.code,
          userId: e.user_id || null,
          amount: Number(e.amount),
          balanceAfter: Number(e.balance_after),
        })),
    })),
    total: Number(n),
    page,
    pageSize,
  };
}

/**
 * Customer wallets over a period: opening balance, movements by type, closing balance, and
 * whether opening + movements = closing. Also compares gateway fundings with ledger credits.
 */
export async function walletReconciliation(db, { from, to }) {
  const start = lagosMidnight(from);
  const end = new Date(lagosMidnight(to).getTime() + DAY);
  const walletEntries = () =>
    db('ledger_entries as e')
      .join('ledger_accounts as a', 'a.id', 'e.account_id')
      .where('a.kind', 'user_wallet');
  const sum = async (q) => Number((await q.sum({ s: 'e.amount' }))[0].s || 0);
  const opening = await sum(walletEntries().where('e.created_at', '<', start));
  const closing = await sum(walletEntries().where('e.created_at', '<', end));
  const byType = await walletEntries()
    .join('ledger_transactions as l', 'l.id', 'e.ledger_transaction_id')
    .where('e.created_at', '>=', start)
    .where('e.created_at', '<', end)
    .groupBy('l.type')
    .select(
      'l.type',
      db.raw('COUNT(*) as n'),
      db.raw('COALESCE(SUM(CASE WHEN e.amount > 0 THEN e.amount ELSE 0 END), 0) as credits'),
      db.raw('COALESCE(SUM(CASE WHEN e.amount < 0 THEN -e.amount ELSE 0 END), 0) as debits'),
    )
    .orderBy('l.type');
  const movements = byType.map((r) => ({
    type: r.type,
    count: Number(r.n),
    credits: Number(r.credits),
    debits: Number(r.debits),
    net: Number(r.credits) - Number(r.debits),
  }));
  const net = movements.reduce((s, m) => s + m.net, 0);

  const [gateway] = await db('wallet_fundings')
    .where({ status: 'successful' })
    .where('paid_at', '>=', start)
    .where('paid_at', '<', end)
    .select(db.raw('COUNT(*) as n'), db.raw('COALESCE(SUM(amount), 0) as amount'));
  const ledgerFunding = movements.find((m) => m.type === 'funding')?.credits || 0;
  const integrity = await checkLedgerIntegrity(db);
  return {
    period: { from, to },
    opening,
    movements,
    net,
    closing,
    balanced: opening + net === closing,
    fundings: {
      gatewayCount: Number(gateway.n),
      gatewayAmount: Number(gateway.amount),
      ledgerAmount: ledgerFunding,
      difference: Number(gateway.amount) - ledgerFunding,
    },
    integrity: {
      ok: integrity.ok,
      unbalancedJournals: integrity.unbalancedJournals.length,
      walletMismatches: integrity.walletMismatches.length,
      checkedWallets: integrity.checkedWallets,
    },
  };
}
