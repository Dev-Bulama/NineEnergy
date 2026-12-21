import { formatNaira } from '@nine/shared';
import { HttpError } from '../lib/errors.js';
import { getSetting } from '../services/settings.js';

const invalid = (message) =>
  new HttpError(422, 'VALIDATION_ERROR', message, { fields: { promoCode: message } });

export const normalizeCode = (code) =>
  String(code || '')
    .trim()
    .toUpperCase();

export function promoDiscount(promo, total) {
  let d =
    promo.value_type === 'percent'
      ? Math.floor((total * Number(promo.value)) / 10_000)
      : Number(promo.value);
  if (promo.max_discount != null) d = Math.min(d, Number(promo.max_discount));
  return Math.max(0, Math.min(d, total));
}

/**
 * Check a promo code against an order and return the discount (kobo).
 * Pass `trx` inside the purchase transaction: the code row is locked so usage limits hold
 * under concurrent checkouts.
 */
export async function evaluatePromo(db, user, rawCode, { service, total }, { trx } = {}) {
  const q = trx || db;
  if ((await getSetting(db, 'features'))?.promoCodes === false)
    throw invalid('Promo codes aren’t available right now.');
  const code = normalizeCode(rawCode);
  let query = q('promo_codes').where({ code });
  if (trx) query = query.forUpdate();
  const promo = await query.first();
  const now = new Date();
  if (!promo || !promo.is_active) throw invalid('That promo code isn’t valid.');
  if (promo.starts_at && new Date(promo.starts_at) > now)
    throw invalid('That promo code isn’t active yet.');
  if (promo.ends_at && new Date(promo.ends_at) <= now)
    throw invalid('That promo code has expired.');
  if (promo.service_id && Number(promo.service_id) !== Number(service.id))
    throw invalid('That code doesn’t apply to this service.');
  if (promo.category_id && Number(promo.category_id) !== Number(service.category_id))
    throw invalid('That code doesn’t apply to this service.');
  if (total < Number(promo.min_amount))
    throw invalid(
      `This code needs a purchase of at least ${formatNaira(Number(promo.min_amount))}.`,
    );
  const used = (where) =>
    q('promo_redemptions')
      .where({ promo_code_id: promo.id, status: 'applied', ...where })
      .count({ n: '*' })
      .then(([r]) => Number(r.n));
  if (promo.usage_limit != null && (await used({})) >= promo.usage_limit)
    throw invalid('That promo code has been fully used.');
  if ((await used({ user_id: user.id })) >= promo.per_user_limit)
    throw invalid('You’ve already used this promo code.');
  if (promo.first_purchase_only) {
    const prior = await q('transactions')
      .where({ user_id: user.id })
      .whereIn('status', ['successful', 'pending', 'processing'])
      .first('id');
    if (prior) throw invalid('This code is for your first purchase only.');
  }
  const discount = promoDiscount(promo, total);
  if (!discount) throw invalid('That code gives no discount on this order.');
  return { promo, discount };
}
