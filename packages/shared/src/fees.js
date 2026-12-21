/**
 * Wallet funding fee maths, shared by the API (authoritative) and the clients (display).
 * All values are integer kobo; percentages are basis points (150 = 1.5%).
 *
 * A rule describes what the GATEWAY charges on the amount it collects (`gross`):
 *   fee(gross) = min(cap, ceil(gross × bps / 10 000) + (gross ≥ flatFrom ? flat : 0))
 *
 * bearer 'customer': the customer pays gross so that gross − gatewayFee(gross) ≥ amount
 *   (we gross up, so the platform is neutral).
 * bearer 'platform': the customer pays exactly `amount`; the platform absorbs the gateway fee.
 */

/** @typedef {{ bps:number, flat:number, flatFrom:number, cap:number }} FeeRule */

export function gatewayFee(gross, rule) {
  if (!rule) return 0;
  const pct = Math.ceil((gross * rule.bps) / 10_000);
  const flat = gross >= (rule.flatFrom ?? 0) ? rule.flat || 0 : 0;
  const fee = pct + flat;
  return rule.cap ? Math.min(rule.cap, fee) : fee;
}

/**
 * @param {number} amount  kobo the customer wants credited to their wallet
 * @param {FeeRule|null} rule
 * @param {'customer'|'platform'} bearer
 * @returns {{ amount:number, fee:number, gross:number }}
 */
export function fundingQuote(amount, rule, bearer = 'customer') {
  if (!Number.isSafeInteger(amount) || amount <= 0)
    throw new RangeError('amount must be positive kobo');
  if (bearer !== 'customer' || !rule) return { amount, fee: 0, gross: amount };
  let gross = amount;
  for (let i = 0; i < 20; i++) {
    const next = amount + gatewayFee(gross, rule);
    if (next === gross) break;
    gross = next;
  }
  // Guarantee the invariant even at threshold edges (flatFrom / cap boundaries).
  while (gross - gatewayFee(gross, rule) < amount) gross += 1;
  return { amount, fee: gross - amount, gross };
}
