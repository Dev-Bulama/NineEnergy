import pino from 'pino';
import { env } from '../config/env.js';

/** Paths that must never reach the logs (PINs, tokens, secrets, card data). */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["api-key"]',
  'req.headers["secret-key"]',
  'req.headers["public-key"]',
  '*.password',
  '*.pin',
  '*.token',
  '*.secret',
  '*.secretKey',
  '*.apiKey',
  '*.cardNumber',
  '*.code',
  '*.currentPin',
  '*.newPassword',
  '*.currentPassword',
  '*.accessToken',
  '*.refreshToken',
  '*.mfaToken',
  '*.captchaToken',
  'req.headers["x-device-trust"]',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
];

export const logger = pino({
  level: env.isTest ? 'silent' : env.LOG_LEVEL,
  redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  base: { service: 'nine-api' },
  ...(env.NODE_ENV === 'development'
    ? { transport: { target: 'pino-pretty', options: { colorize: true } } }
    : {}),
});
