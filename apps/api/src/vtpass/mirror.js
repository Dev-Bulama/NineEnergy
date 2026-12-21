import { classify, nairaToKobo } from './mapping.js';

const STATUS = {
  successful: 'successful',
  failed: 'failed',
  reversed: 'reversed',
  pending: 'pending',
  unknown_request: 'not_found',
};

/**
 * Record what VTpass says about a transaction in `vtpass_transactions` (our mirror of
 * VTpass's side). Upsert by VTpass transactionId (or request_id when there is none).
 * Never moves money.
 */
export async function mirrorResponse(
  db,
  res,
  { source, transactionId = null, importRunId = null },
) {
  const tx = res?.content?.transactions;
  const requestId = res?.requestId ? String(res.requestId) : null;
  const providerId = tx?.transactionId ? String(tx.transactionId) : null;
  if (!requestId && !providerId) return null;
  const cls = classify(res);
  if (cls.outcome === 'unknown_request') return null; // nothing on VTpass's side
  const row = {
    dedupe_key: (providerId || `req:${requestId}`).slice(0, 80),
    request_id: requestId,
    provider_transaction_id: providerId,
    service_code: null,
    product_name: tx?.product_name ? String(tx.product_name).slice(0, 150) : null,
    beneficiary: tx?.unique_element ? String(tx.unique_element).slice(0, 80) : null,
    amount: nairaToKobo(tx?.amount ?? tx?.unit_price ?? res.amount),
    commission: nairaToKobo(tx?.commission),
    total_charged: nairaToKobo(tx?.total_amount),
    status: STATUS[cls.outcome] || 'pending',
    raw_status: (cls.status || cls.code || '').slice(0, 60),
    vtpass_date: res.transaction_date ? new Date(res.transaction_date) : null,
    raw: JSON.stringify(stripSecrets(res)).slice(0, 60_000),
    source,
    import_run_id: importRunId,
  };
  if (transactionId) {
    row.matched_transaction_id = transactionId;
    row.match_type = 'request_id';
  }
  // A requery for the same request may first come back without a transactionId: fold into one row.
  if (providerId && requestId) {
    await db('vtpass_transactions')
      .where({ dedupe_key: `req:${requestId}` })
      .update({ dedupe_key: row.dedupe_key })
      .catch(() => {});
  }
  const update = Object.keys(row).filter(
    (k) => !['dedupe_key', 'source', 'import_run_id'].includes(k) && row[k] !== null,
  );
  await db('vtpass_transactions').insert(row).onConflict('dedupe_key').merge(update);
  return row.dedupe_key;
}

export function stripSecrets(res) {
  const copy = JSON.parse(JSON.stringify(res || {}));
  for (const k of [
    'purchased_code',
    'mainToken',
    'token',
    'Token',
    'bonusToken',
    'cards',
    'tokens',
    'KCT1',
    'KCT2',
  ])
    if (k in copy) copy[k] = '[redacted]';
  return copy;
}
