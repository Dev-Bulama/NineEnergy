import { describe, it, expect } from 'vitest';
import { encrypt, decrypt, maskSecret, hmac, randomCode, safeEqual } from '../../src/lib/crypto.js';

describe('crypto', () => {
  it('round-trips AES-256-GCM with a fresh IV each time', () => {
    const a = encrypt('sk_live_abcdef123456');
    const b = encrypt('sk_live_abcdef123456');
    expect(a).not.toBe(b);
    expect(a).not.toContain('abcdef');
    expect(decrypt(a)).toBe('sk_live_abcdef123456');
  });

  it('detects tampering', () => {
    const [v, iv, tag, ct] = encrypt('secret').split('.');
    const flipped = Buffer.from(ct, 'base64url');
    flipped[0] ^= 1;
    expect(() => decrypt([v, iv, tag, flipped.toString('base64url')].join('.'))).toThrow();
    expect(() => decrypt('nonsense')).toThrow();
  });

  it('masks secrets for display', () => {
    expect(maskSecret('sk_live_1234567890abcd')).toBe('sk_live_****abcd');
    expect(maskSecret('pk_test_zzzzzzzz9876')).toBe('pk_test_****9876');
    expect(maskSecret('plainsecretvalue')).toBe('****alue');
    expect(maskSecret('short')).toBe('****');
  });

  it('makes uniform 6-digit codes and keyed hashes', () => {
    for (let i = 0; i < 50; i++) expect(randomCode()).toMatch(/^\d{6}$/);
    expect(hmac('123456')).toHaveLength(64);
    expect(hmac('123456')).toBe(hmac('123456'));
    expect(safeEqual('a', 'a')).toBe(true);
    expect(safeEqual('a', 'ab')).toBe(false);
  });
});
