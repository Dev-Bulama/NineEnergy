import argon2 from 'argon2';
import { env } from '../config/env.js';

// OWASP argon2id baseline (m=19 MiB, t=2). Tests use cheaper params for speed.
const OPTS = env.isTest
  ? { type: argon2.argon2id, memoryCost: 1024, timeCost: 1, parallelism: 1 }
  : { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const hashSecret = (plain) => argon2.hash(plain, OPTS);

export async function verifySecret(hash, plain) {
  try {
    return await argon2.verify(hash, plain);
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
