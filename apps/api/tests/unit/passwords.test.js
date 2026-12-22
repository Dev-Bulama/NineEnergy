import { describe, it, expect, vi } from 'vitest';

// Made by the previous `argon2` package (node-argon2) with the production settings, before the
// switch: every existing password and PIN hash looks like this and must keep verifying.
const OLD =
  '$argon2id$v=19$m=19456,t=2,p=1$07MHRYUQu9w72qYDuVdsXw$wIdPvO8p7mo5sEPJbGdbvrGvDlkmRTymoJSb98g4V7A';
const PW = 'Passw0rd!x ñ€';

describe('password hashing', () => {
  it('verifies hashes made by the previous argon2 library and makes argon2id hashes', async () => {
    const p = await import('../../src/lib/passwords.js');
    expect(await p.hashingBackend()).toBe('native');
    expect(await p.verifySecret(OLD, PW)).toBe(true);
    expect(await p.verifySecret(OLD, 'Passw0rd!x')).toBe(false);
    const h = await p.hashSecret(PW);
    expect(h).toMatch(/^\$argon2id\$v=19\$/);
    expect(await p.verifySecret(h, PW)).toBe(true);
    expect(await p.verifySecret('not-a-hash', PW)).toBe(false);
  });

  it('falls back to WebAssembly when no native binary can load (old glibc), and still starts', async () => {
    vi.resetModules();
    vi.doMock('@node-rs/argon2', () => {
      throw new Error("version `GLIBC_2.99' not found");
    });
    const p = await import('../../src/lib/passwords.js');
    expect(await p.hashingBackend()).toBe('wasm');
    expect(await p.verifySecret(OLD, PW)).toBe(true);
    const h = await p.hashSecret(PW);
    expect(h).toMatch(/^\$argon2id\$/);
    expect(await p.verifySecret(h, PW)).toBe(true);
    vi.doUnmock('@node-rs/argon2');
  });
});
