import { randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { logger } from './logger.js';

/**
 * argon2id hashing for passwords and PINs.
 *
 * Uses @node-rs/argon2, whose prebuilt Linux binary needs only glibc 2.14, so it loads on older
 * hosts such as Hostinger (the `argon2` package's binary needed glibc 2.34 and crashed there).
 * If no native binary can load at all, it falls back to hash-wasm (pure WebAssembly): slower,
 * but the app still starts. All three produce and verify the same standard
 * `$argon2id$v=19$m=…,t=…,p=…$salt$hash` strings, so existing hashes keep working.
 */
// OWASP argon2id baseline (m=19 MiB, t=2). Tests use cheaper params for speed.
const P = env.isTest
  ? { memoryCost: 1024, timeCost: 1, parallelism: 1 }
  : { memoryCost: 19456, timeCost: 2, parallelism: 1 };
const ARGON2ID = 2; // @node-rs/argon2 Algorithm.Argon2id

let impl;
function load() {
  impl ??= import('@node-rs/argon2')
    .then((m) => ({
      name: 'native',
      hash: (plain) => m.hash(plain, { algorithm: ARGON2ID, ...P }),
      verify: (hash, plain) => m.verify(hash, plain),
    }))
    .catch(async (err) => {
      logger.warn({ err: err.message }, 'native argon2 unavailable; using WebAssembly argon2');
      const w = await import('hash-wasm');
      return {
        name: 'wasm',
        hash: (plain) =>
          w.argon2id({
            password: plain,
            salt: randomBytes(16),
            parallelism: P.parallelism,
            iterations: P.timeCost,
            memorySize: P.memoryCost,
            hashLength: 32,
            outputType: 'encoded',
          }),
        verify: (hash, plain) => w.argon2Verify({ password: plain, hash }),
      };
    });
  return impl;
}

/** Which implementation is in use ('native' or 'wasm'); for preflight and tests. */
export const hashingBackend = async () => (await load()).name;

export const hashSecret = async (plain) => (await load()).hash(plain);

export async function verifySecret(hash, plain) {
  try {
    return await (await load()).verify(hash, plain);
  } catch {
    return false;
  }
}

// Verified against when the account doesn't exist, so response time doesn't reveal it.
let dummy;
export async function dummyVerify(plain) {
  dummy ??= await hashSecret('not-a-real-password-0');
  await verifySecret(dummy, plain);
  return false;
}
