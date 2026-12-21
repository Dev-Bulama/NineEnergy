/**
 * Pricing engine (pure). All values integer kobo; percentages in basis points.
 *
 * Rule kinds:
 *  - markup   → added to a fixed-price variation's VTpass cost to get its selling price
 *  - fee      → convenience fee added to the order
 *  - discount → taken off the order
 * For each kind the most specific active rule wins: variation > service > category > global;
 * at the same scope a rule for the user's tier beats an all-tiers rule. An admin price
 * override on a variation beats any markup.
 */

const SCOPE_RANK = { variation: 4, service: 3, category: 2, global: 1 };

export function applyRule(base, rule) {
  if (!rule || base <= 0) return 0;
  let v =
    rule.value_type === 'percent'
      ? Math.round((base * Number(rule.value)) / 10_000)
      : Number(rule.value);
  if (rule.cap != null) v = Math.min(v, Number(rule.cap));
  return Math.max(0, v);
}

/** Pick the winning rule of `kind` for this service/variation/tier at `now`. */
export function pickRule(
  rules,
  kind,
  { categoryId, serviceId, variationId, tier = 'customer', now = new Date() },
) {
  let best = null;
  let bestScore = -1;
  for (const r of rules) {
    if (r.kind !== kind || !r.is_active) continue;
    if (r.starts_at && new Date(r.starts_at) > now) continue;
    if (r.ends_at && new Date(r.ends_at) <= now) continue;
    if (r.tier && r.tier !== tier) continue;
    const id = Number(r.scope_id);
    const applies =
      r.scope === 'global' ||
      (r.scope === 'category' && id === Number(categoryId)) ||
      (r.scope === 'service' && id === Number(serviceId)) ||
      (r.scope === 'variation' && variationId != null && id === Number(variationId));
    if (!applies) continue;
    const score = SCOPE_RANK[r.scope] * 10 + (r.tier ? 1 : 0);
    if (score > bestScore || (score === bestScore && r.id > best.id)) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}

/** Selling price of one unit of a fixed-price variation (null for open-amount ones). */
export function unitPrice(variation, rules, ctx) {
  if (!variation || variation.cost_price == null) return null;
  if (variation.price_override != null) return Number(variation.price_override);
  const cost = Number(variation.cost_price);
  return cost + applyRule(cost, pickRule(rules, 'markup', { ...ctx, variationId: variation.id }));
}

/**
 * Quote an order.
 * @param {{ service, variation?, amount?, quantity?, tier?, rules, now? }} p
 *   amount: kobo the customer entered (open-amount services: airtime, electricity…)
 * @returns {{ unitPrice:number|null, amount:number, fee:number, discount:number, total:number }}
 */
export function quoteOrder({
  service,
  variation,
  amount,
  quantity = 1,
  tier = 'customer',
  rules = [],
  now = new Date(),
}) {
  const ctx = {
    categoryId: service.category_id,
    serviceId: service.id,
    variationId: variation?.id,
    tier,
    now,
  };
  const unit = variation?.fixed_price ? unitPrice(variation, rules, ctx) : null;
  const face = unit != null ? unit * quantity : amount;
  if (!Number.isSafeInteger(face) || face <= 0) throw new RangeError('Invalid amount');
  const fee = applyRule(face, pickRule(rules, 'fee', ctx));
  const discount = Math.min(applyRule(face, pickRule(rules, 'discount', ctx)), face + fee);
  return { unitPrice: unit, amount: face, fee, discount, total: face + fee - discount };
}
