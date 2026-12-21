/**
 * Normalise a Nigerian mobile number to E.164 (+234XXXXXXXXXX).
 * Accepts 08012345678, 8012345678, 2348012345678, +234 801 234 5678.
 * @returns {string|null} null when it isn't a valid Nigerian mobile number
 */
export function normalizeNgPhone(input) {
  if (typeof input !== 'string') return null;
  let d = input.replace(/[\s\-().]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (!/^\d+$/.test(d)) return null;
  if (d.startsWith('234')) d = d.slice(3);
  else if (d.startsWith('0')) d = d.slice(1);
  // Nigerian mobile numbers: 10 digits after the country code, starting 7, 8 or 9.
  if (!/^[789][01]\d{8}$/.test(d)) return null;
  return `+234${d}`;
}

/** +2348012345678 → 0801 234 5678 */
export function formatNgPhone(e164) {
  const m = /^\+234(\d{3})(\d{3})(\d{4})$/.exec(e164 || '');
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : e164;
}

/** Mask for display in "we sent a code to …" messages: 0801 *** **78 */
export function maskPhone(e164) {
  const m = /^\+234(\d{3})\d{5}(\d{2})$/.exec(e164 || '');
  return m ? `0${m[1]} *** **${m[2]}` : '';
}

/** j***@example.com */
export function maskEmail(email) {
  const [u, d] = String(email || '').split('@');
  if (!d) return '';
  return `${u.slice(0, 1)}${'*'.repeat(Math.max(2, Math.min(u.length - 1, 5)))}@${d}`;
}
