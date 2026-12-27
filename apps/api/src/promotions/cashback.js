import { postJournal, systemAccountId } from '../wallet/ledger.js';

/**
 * Cashback was removed: no new cashback is paid. Orders that earned cashback before then keep
 * it, and if such an order is reversed later the cashback is taken back here.
 */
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
