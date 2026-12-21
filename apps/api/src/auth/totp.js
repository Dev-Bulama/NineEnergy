import crypto from 'node:crypto';
import { TOTP, Secret } from 'otpauth';
import QRCode from 'qrcode';
import { APP_NAME } from '@nine/shared';
import { encrypt, decrypt, sha256 } from '../lib/crypto.js';
import { parseJson } from '../lib/json.js';

const totpFor = (secretBase32, label) =>
  new TOTP({
    issuer: APP_NAME,
    label,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secretBase32),
  });

/** New secret → { secret (base32, for manual entry), otpauthUrl, qrDataUrl, encrypted } */
export async function createTotpSecret(label) {
  const secret = new Secret({ size: 20 }).base32;
  const otpauthUrl = totpFor(secret, label).toString();
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, {
    margin: 1,
    width: 220,
    color: { dark: '#000000', light: '#FFFFFF' },
  });
  return { secret, otpauthUrl, qrDataUrl, encrypted: encrypt(secret) };
}

/**
 * Validate a TOTP code (±1 step). Returns the matched time step, or null. Callers must
 * reject a step ≤ the last accepted one (replay guard).
 */
export function checkTotp(encryptedSecret, code, label = 'user') {
  const secret = decrypt(encryptedSecret);
  const delta = totpFor(secret, label).validate({ token: code, window: 1 });
  if (delta === null) return null;
  return Math.floor(Date.now() / 30_000) + delta;
}

/** 10 recovery codes like "7KQ2M-XH4PD"; store only hashes. */
export function generateRecoveryCodes() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part = () =>
    Array.from({ length: 5 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
  const codes = Array.from({ length: 10 }, () => `${part()}-${part()}`);
  return { codes, hashes: codes.map((c) => sha256(c)) };
}

/** Returns remaining hashes if the code matched, else null. */
export function useRecoveryCode(storedJson, code) {
  const hashes = parseJson(storedJson) || [];
  const h = sha256(code.toUpperCase());
  if (!hashes.includes(h)) return null;
  return hashes.filter((x) => x !== h);
}
