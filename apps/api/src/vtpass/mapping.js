import crypto from 'node:crypto';

/**
 * Pure VTpass helpers (no I/O): request ids, money conversion, response → outcome mapping,
 * and extraction of the things customers need on a receipt (tokens, pins, units).
 * Source of truth: https://vtpass.com/documentation/ (response codes, requery, webhook pages).
 */

const LAGOS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Lagos',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** YYYYMMDDHHmm in Africa/Lagos (VTpass requires today's Lagos date-time first). */
export function lagosStamp(date = new Date()) {
  const p = Object.fromEntries(LAGOS.formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}${p.month}${p.day}${p.hour}${p.minute}`;
}

/** request_id: 12-digit Lagos stamp + 12 random alphanumerics (24 chars). Generated once per order. */
export function newRequestId(date = new Date()) {
  const suffix = crypto.randomBytes(9).toString('base64url').replace(/[-_]/g, 'x').slice(0, 12);
  return `${lagosStamp(date)}${suffix}`;
}

export const isValidRequestId = (id) => /^\d{12}[A-Za-z0-9]{0,40}$/.test(id) && id.length >= 12;

/** Naira (number | numeric string from VTpass) → integer kobo. */
export function nairaToKobo(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}
/** kobo → naira number for VTpass payloads (2 dp). */
export const koboToNaira = (k) => Math.round(k) / 100;

/** Codes that mean the purchase was NOT carried out (safe to refund immediately). */
const FAILED_CODES = new Set([
  '010',
  '011',
  '012',
  '013',
  '016',
  '017',
  '018',
  '019',
  '020',
  '021',
  '022',
  '023',
  '024',
  '025',
  '026',
  '027',
  '028',
  '030',
  '031',
  '032',
  '034',
  '035',
  '085',
  '087',
  '091',
]);

/**
 * Map a pay/requery/webhook response to our outcome.
 * @returns {{ outcome:'successful'|'failed'|'reversed'|'pending'|'unknown_request', code, status, message }}
 *   - anything unclear is 'pending' (VTpass: "treat as pending and requery")
 *   - 'unknown_request' (015 on requery) means VTpass never saw this request_id
 */
export function classify(res) {
  if (!res || typeof res !== 'object')
    return { outcome: 'pending', code: null, status: null, message: 'No response' };
  const code = res.code != null ? String(res.code).padStart(3, '0') : null;
  const status = res.content?.transactions?.status
    ? String(res.content.transactions.status).toLowerCase()
    : null;
  const message = res.response_description ? String(res.response_description).slice(0, 255) : null;
  const base = { code, status, message };
  if (code === '000') {
    if (status === 'delivered' || status === 'successful')
      return { ...base, outcome: 'successful' };
    if (status === 'failed') return { ...base, outcome: 'failed' };
    if (status === 'reversed') return { ...base, outcome: 'reversed' };
    return { ...base, outcome: 'pending' }; // initiated, pending, anything new
  }
  if (code === '040') return { ...base, outcome: 'reversed' };
  if (code === '015') return { ...base, outcome: 'unknown_request' };
  if (FAILED_CODES.has(code)) return { ...base, outcome: 'failed' };
  return { ...base, outcome: 'pending' }; // 099, 089, 083, 014, 044, unexpected
}

/** Customer-facing message for a failed provider code. */
export function failureMessage(code) {
  switch (code) {
    case '013':
      return 'The amount is below the minimum allowed for this service.';
    case '017':
      return 'The amount is above the maximum allowed for this service.';
    case '018':
      return 'This service is temporarily unavailable. You have not been charged.';
    case '019':
      return 'A similar purchase was made seconds ago. Please wait a moment before retrying.';
    case '030':
      return 'The biller can’t be reached right now. Please try again later.';
    case '034':
    case '035':
      return 'This service is temporarily unavailable.';
    default:
      return 'The purchase could not be completed.';
  }
}

const SECRET_KEYS = [
  'purchased_code',
  'mainToken',
  'token',
  'Token',
  'bonusToken',
  'cards',
  'tokens',
  'Pin',
  'pin',
  'pins',
  'KCT1',
  'KCT2',
];

/**
 * Pull receipt values out of a successful response. Secrets (tokens, pins, cards) are returned
 * separately so they can be encrypted; `sanitized` is the response with those removed.
 */
export function extractReceipt(res) {
  if (!res || typeof res !== 'object') return { secrets: null, info: {}, sanitized: res };
  const secrets = {};
  // Text fields first; a bare number is used only if it is exact (never a rounded token).
  const exact = (v) =>
    typeof v === 'string' ? v.trim() : Number.isSafeInteger(v) ? String(v) : '';
  const token =
    exact(res.mainToken) || exact(res.token) || exact(res.Token) || tokenFrom(res.purchased_code);
  if (token) secrets.token = String(token);
  if (res.bonusToken) secrets.bonusToken = String(res.bonusToken);
  if (Array.isArray(res.cards) && res.cards.length) {
    secrets.cards = res.cards.map((c) => ({
      serial: c.Serial ?? c.serial ?? null,
      pin: String(c.Pin ?? c.pin ?? ''),
    }));
  }
  if (Array.isArray(res.tokens) && res.tokens.length) secrets.tokens = res.tokens.map(String);
  if (res.purchased_code && !secrets.token && !secrets.cards)
    secrets.code = String(res.purchased_code);
  if (res.KCT1 && res.KCT1 !== 'N\\A')
    secrets.kct = [res.KCT1, res.KCT2].filter((k) => k && k !== 'N\\A');

  const info = {
    customerName: res.customerName || res.content?.transactions?.name || null,
    customerAddress: res.customerAddress || null,
    units: res.mainTokenUnits ?? res.units ?? null,
    tokenAmount: res.mainsTokenAmount ?? null,
    tax: res.mainTokenTax ?? null,
    exchangeReference: res.exchangeReference || null,
    providerTransactionId: res.content?.transactions?.transactionId
      ? String(res.content.transactions.transactionId)
      : null,
    commission: nairaToKobo(res.content?.transactions?.commission),
    providerTotal: nairaToKobo(res.content?.transactions?.total_amount),
  };

  const sanitized = JSON.parse(JSON.stringify(res));
  for (const k of SECRET_KEYS) if (k in sanitized) sanitized[k] = '[encrypted]';
  return { secrets: Object.keys(secrets).length ? secrets : null, info, sanitized };
}

function tokenFrom(purchased) {
  const m = /token\s*:?\s*([0-9][0-9\- ]{9,})/i.exec(purchased || '');
  return m ? m[1].replace(/[\s-]+/g, '') : null;
}

/** Normalise a VTpass verify response for display. */
export function verifyInfo(res) {
  const c = res?.content || {};
  if (res?.code !== '000' || c.error || c.WrongBillersCode === true) {
    return {
      ok: false,
      message: c.error || 'We couldn’t verify that number. Check it and try again.',
    };
  }
  return {
    ok: true,
    customerName: c.Customer_Name || c.customer_name || c.Name || null,
    address: c.Address || c.address || null,
    meterType: c.Meter_Type || null,
    minimumAmount: nairaToKobo(c.Min_Purchase_Amount ?? c.Minimum_Amount),
    arrears: nairaToKobo(c.Customer_Arrears),
    currentBouquet: c.Current_Bouquet || null,
    renewalAmount: nairaToKobo(c.Renewal_Amount),
    dueDate: c.Due_Date || null,
    status: c.Status || null,
  };
}
