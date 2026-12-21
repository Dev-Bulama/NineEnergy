import { formatNaira } from '@nine/shared';
import { postJournal, systemAccountId } from '../wallet/ledger.js';
import { notifyLater } from '../notifications/index.js';

/** The most specific active rule (service > category > everything) for an order. */
export function pickCashbackRule(rules, { serviceId, categoryId, total, now = new Date() }) {
  let best = null;
  let bestRank = -1;
  for (const r of rules) {
    if (!r.is_active) continue;
    if (r.starts_at && new Date(r.starts_at) > now) continue;
    if (r.ends_at && new Date(r.ends_at) <= now) continue;
    if (total < Number(r.min_amount || 0)) continue;
    let rank = 1;
    if (r.service_id) rank = Number(r.service_id) === Number(serviceId) ? 3 : -1;
    else if (r.category_id) rank = Number(r.category_id) === Number(categoryId) ? 2 : -1;
    if (rank < 0) continue;
    if (rank > bestRank || (rank === bestRank && r.id > best.id)) {
      best = r;
      bestRank = rank;
    }
  }
  return best;
}

export function cashbackAmount(rule, total) {
  if (!rule) return 0;
  let v = Math.floor((total * Number(rule.percent_bp)) / 10_000);
  if (rule.cap != null) v = Math.min(v, Number(rule.cap));
  return Math.max(0, v);
}

/** Credit cashback for a successful order. Exactly once (ledger unique source). */
export async function awardCashback(db, transactionId) {
  const t = await db('transactions as t')
    .join('services as s', 's.id', 't.service_id')
    .where('t.id', transactionId)
    .first('t.*', 's.category_id', 's.short_name', 's.name as service_name');
  if (!t || t.status !== 'successful' || Number(t.cashback) > 0) return 0;
  const rules = await db('cashback_rules').where({ is_active: true });
  const total = Number(t.total);
  const amount = cashbackAmount(
    pickCashbackRule(rules, { serviceId: t.service_id, categoryId: t.category_id, total }),
    total,
  );
  if (!amount) return 0;
  const posted = await db.transaction(async (trx) => {
    const row = await trx('transactions')
      .where({ id: t.id })
      .forUpdate()
      .first('status', 'cashback');
    if (row.status !== 'successful' || Number(row.cashback) > 0) return false;
    const wallet = await trx('wallets').where({ user_id: t.user_id }).first('account_id');
    const res = await postJournal(trx, {
      type: 'cashback',
      description: `Cashback ${t.reference}`,
      sourceType: 'transaction',
      sourceId: t.id,
      lines: [
        { accountId: await systemAccountId(trx, 'promotions'), amount: -amount },
        { accountId: wallet.account_id, amount },
      ],
    });
    if (res.duplicate) return false;
    await trx('transactions').where({ id: t.id }).update({ cashback: amount });
    return true;
  });
  if (!posted) return 0;
  notifyLater(
    db,
    t.user_id,
    {
      category: 'wallet',
      type: 'cashback',
      title: `${formatNaira(amount)} cashback`,
      body: `You earned ${formatNaira(amount)} cashback on your ${t.short_name || t.service_name} purchase.`,
      link: `/app/transactions/${t.reference}`,
    },
    { email: false },
  );
  return amount;
}

/**
 * Inside a reversal-after-success: take back cashback that was paid. Runs after the wallet has
 * been refunded the order total, which is always larger, so it can't overdraw.
 */
export async function clawbackCashback(trx, t, walletAccountId) {
  const amount = Number(t.cashback);
  if (!amount) return;
  await postJournal(trx, {
    type: 'cashback_reversal',
    description: `Cashback reversed ${t.reference}`,
    sourceType: 'transaction',
    sourceId: t.id,
    lines: [
      { accountId: walletAccountId, amount: -amount },
      { accountId: await systemAccountId(trx, 'promotions'), amount },
    ],
  });
}
