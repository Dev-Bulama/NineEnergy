/**
 * Money helpers. All amounts are integers in KOBO (1 NGN = 100 kobo).
 * Never use floats for money.
 */

const NGN = new Intl.NumberFormat('en-NG', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Convert a naira value (number or numeric string, max 2 decimals) to integer kobo.
 * Parses the decimal string directly so 0.1 + 0.2 style float errors cannot occur.
 * @param {number|string} naira
 * @returns {number}
 */
export function toKobo(naira) {
  const s = String(naira).trim().replace(/,/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) {
    throw new TypeError(`Invalid naira amount: ${naira}`);
  }
  const negative = s.startsWith('-');
  const [whole, frac = ''] = s.replace('-', '').split('.');
  const kobo = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(kobo)) throw new RangeError('Amount out of range');
  return negative ? -kobo : kobo;
}

/**
 * Format integer kobo as "₦12,500.00".
 * @param {number|bigint} kobo
 * @param {{ symbol?: boolean }} [opts]
 * @returns {string}
 */
export function formatNaira(kobo, opts = {}) {
  const { symbol = true } = opts;
  const k = typeof kobo === 'bigint' ? kobo : BigInt(Math.trunc(Number(kobo)));
  const negative = k < 0n;
  const abs = negative ? -k : k;
  const whole = abs / 100n;
  const frac = abs % 100n;
  const body = NGN.format(Number(whole)).replace(/\.00$/, '') + '.' + String(frac).padStart(2, '0');
  return `${negative ? '-' : ''}${symbol ? '₦' : ''}${body}`;
}
