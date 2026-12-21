import crypto from 'node:crypto';
import { env } from '../config/env.js';

const KEY = Buffer.from(env.APP_ENCRYPTION_KEY, 'base64');
if (KEY.length !== 32) throw new Error('APP_ENCRYPTION_KEY must be 32 bytes (base64)');
const HMAC_KEY = crypto.createHmac('sha256', KEY).update('nine:hmac').digest();

/** AES-256-GCM → "v1.<iv>.<tag>.<ciphertext>" (base64url parts). */
export function encrypt(plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), ct]
    .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
    .join('.');
}

export function decrypt(payload) {
  const [v, iv, tag, ct] = String(payload).split('.');
  if (v !== 'v1' || !iv || !tag || ct === undefined) throw new Error('Bad ciphertext');
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}

/** Mask a secret for display: sk_live_****abcd */
export function maskSecret(value) {
  const s = String(value || '');
  if (s.length <= 8) return '****';
  const prefix = /^([a-z]+_(?:live|test)_)/i.exec(s)?.[1] ?? '';
  return `${prefix}****${s.slice(-4)}`;
}

export const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

/** Keyed hash for short codes (OTP) so a DB leak can't brute-force them offline. */
export const hmac = (v) => crypto.createHmac('sha256', HMAC_KEY).update(String(v)).digest('hex');

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

/** Uniform 6-digit code. */
export const randomCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
