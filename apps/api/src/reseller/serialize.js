import { serializeTransaction } from '../orders/serialize.js';

/** A transaction as the reseller API and webhooks show it (owner view: tokens included). */
export function apiTransaction(t) {
  const s = serializeTransaction(t, { withSecrets: true });
  return {
    reference: s.reference,
    clientReference: t.client_reference || null,
    status: s.status === 'initiated' || s.status === 'processing' ? 'processing' : s.status,
    service: s.service.code,
    category: s.service.category,
    variation: t.variation_code || null,
    beneficiary: s.beneficiary,
    phone: s.phone,
    quantity: s.quantity,
    amount: s.amount,
    fee: s.fee,
    discount: s.discount,
    total: s.total,
    customerName: s.customerName,
    units: s.units,
    // What the customer receives: electricity token, exam PINs (cards), voucher codes.
    token: s.secrets?.token || null,
    cards: s.secrets?.cards || null,
    codes: s.secrets
      ? [s.secrets.code, ...(s.secrets.tokens || []), ...(s.secrets.kct || [])].filter(Boolean)
      : null,
    message: s.message,
    createdAt: s.createdAt,
    completedAt: s.completedAt,
  };
}
