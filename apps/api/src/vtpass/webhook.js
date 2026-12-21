import crypto from 'node:crypto';
import { logger } from '../lib/logger.js';
import { parseJson } from '../lib/json.js';
import { requeryTransaction } from '../orders/purchase.js';
import { syncCatalogue } from '../catalogue/importer.js';

/**
 * VTpass callback (https://vtpass.com/documentation/callback-api-integration/).
 * VTpass webhooks are NOT signed, so the body is never trusted: it is stored, acknowledged
 * with {"response":"success"} at once, and the order is settled by requerying VTpass.
 */
export async function receiveVtpassWebhook(db, { rawBody, ip }) {
  const text = rawBody.toString('utf8');
  const payload = parseJson(text, {});
  const requestId = payload?.data?.requestId ? String(payload.data.requestId).slice(0, 100) : null;
  const dedupeKey = crypto.createHash('sha256').update(rawBody).digest('hex');
  let eventId = null;
  try {
    [eventId] = await db('payment_gateway_events').insert({
      gateway: 'vtpass',
      event: String(payload.type || 'unknown').slice(0, 80),
      dedupe_key: dedupeKey,
      reference: requestId,
      signature_valid: false, // unsigned by design; we verify by requery instead
      payload: text.slice(0, 65_000),
      ip,
      status: 'received',
    });
  } catch (err) {
    if (err.code !== 'ER_DUP_ENTRY') throw err; // a retry: still acknowledge
  }
  return { eventId, type: payload.type, requestId };
}

export async function processVtpassWebhook(db, { eventId, type, requestId }) {
  let status = 'ignored';
  let error = null;
  try {
    if (type === 'transaction-update' && requestId) {
      const t = await db('transactions').where({ request_id: requestId }).first();
      if (t) {
        await requeryTransaction(db, t);
        status = 'processed';
      } else error = 'unknown request_id';
    } else if (type === 'variations-update' || type === 'variation-update') {
      await syncCatalogue(db);
      status = 'processed';
    }
  } catch (err) {
    status = 'failed';
    error = err.message;
    logger.warn({ err: err.message, requestId }, 'vtpass webhook processing failed');
  }
  if (eventId)
    await db('payment_gateway_events')
      .where({ id: eventId })
      .update({ status, error: error?.slice(0, 255) || null, processed_at: new Date() });
  return status;
}
