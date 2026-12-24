import { imageUrl } from '../catalogue/service.js';
import { decrypt } from '../lib/crypto.js';
import { parseJson } from '../lib/json.js';

const STATUS_LABEL = {
  initiated: 'Processing',
  processing: 'Processing',
  pending: 'Pending',
  successful: 'Successful',
  failed: 'Failed',
  reversed: 'Refunded',
};

/** Customer view of an order. Secrets (tokens/PINs) only with `withSecrets` (owner's receipt). */
export function serializeTransaction(t, { withSecrets = false, events } = {}) {
  const meta = parseJson(t.meta, {});
  let secrets = null;
  if (withSecrets && t.secrets_enc) {
    try {
      secrets = JSON.parse(decrypt(t.secrets_enc));
    } catch {
      secrets = null;
    }
  }
  return {
    reference: t.reference,
    requestId: t.request_id,
    service: {
      code: t.service_code,
      name: t.service_name,
      shortName: t.short_name || t.service_name,
      category: t.category_slug,
      image: imageUrl(t),
    },
    variation: t.variation_name || meta.variationName || null,
    beneficiary: t.beneficiary,
    phone: t.phone,
    quantity: t.quantity,
    amount: Number(t.amount),
    fee: Number(t.fee),
    discount: Number(t.discount),
    promoDiscount: Number(t.promo_discount || 0),
    cashback: Number(t.cashback || 0),
    total: Number(t.total),
    status: t.status,
    statusLabel: STATUS_LABEL[t.status] || t.status,
    message:
      t.status === 'failed' || t.status === 'reversed'
        ? 'Refunded to your wallet.'
        : t.status === 'pending' || t.status === 'processing'
          ? 'Waiting for the provider to confirm. This usually takes a few minutes.'
          : null,
    customerName: t.customer_name,
    customerAddress: t.customer_address,
    subscriptionType: meta.subscriptionType || null,
    units: meta.units ?? null,
    secrets,
    createdAt: t.created_at,
    completedAt: t.completed_at,
    ...(events
      ? { events: events.map((e) => ({ status: e.status, note: e.note, at: e.created_at })) }
      : {}),
  };
}

/** Base query joining what the serializer needs. */
export const transactionQuery = (db) =>
  db('transactions as t')
    .join('services as s', 's.id', 't.service_id')
    .join('service_categories as c', 'c.id', 's.category_id')
    .leftJoin('service_variations as v', 'v.id', 't.variation_id')
    .select(
      't.*',
      's.code as service_code',
      's.name as service_name',
      's.short_name',
      's.image_path',
      's.logo_path',
      'c.slug as category_slug',
      'v.name as variation_name',
      'v.code as variation_code',
    );
