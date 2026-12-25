import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

/** Production limits per IP. Tests multiply by 1000 unless a test passes its own limits. */
export const DEFAULT_LIMITS = {
  login: { windowMs: 15 * 60_000, limit: 20 },
  signup: { windowMs: 60 * 60_000, limit: 10 },
  otp: { windowMs: 15 * 60_000, limit: 15 },
  forgot: { windowMs: 60 * 60_000, limit: 5 },
  refresh: { windowMs: 60_000, limit: 30 },
  sensitive: { windowMs: 15 * 60_000, limit: 20 }, // password, PIN, 2FA changes
  verify: { windowMs: 5 * 60_000, limit: 30 }, // meter/smartcard checks, status checks
  purchase: { windowMs: 60_000, limit: 20 },
  resolve: { windowMs: 15 * 60_000, limit: 30 }, // bank account name look-ups
  apply: { windowMs: 60 * 60_000, limit: 5 }, // job applications
};

export function makeLimiter(name, overrides) {
  const cfg = overrides?.[name] ?? {
    ...DEFAULT_LIMITS[name],
    limit: DEFAULT_LIMITS[name].limit * (env.isTest ? 1000 : 1),
  };
  return rateLimit({
    ...cfg,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many attempts. Please wait a few minutes and try again.',
      },
    },
  });
}
