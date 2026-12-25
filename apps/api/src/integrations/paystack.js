import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { getIntegration } from './store.js';

/**
 * Minimal Paystack client (https://paystack.com/docs/api/). Amounts are kobo, like ours.
 * Base URL comes from env so tests can point it at a local mock.
 */
export async function paystack(db) {
  const cfg = await getIntegration(db, 'paystack');
  if (!cfg.enabled || !cfg.secrets.secretKey) {
    throw new HttpError(
      503,
      'PAYMENTS_UNAVAILABLE',
      'Card and transfer payments are temporarily unavailable. Please try again later.',
    );
  }
  const key = cfg.secrets.secretKey;
  const call = async (method, path, body) => {
    let res;
    try {
      res = await fetch(`${env.PAYSTACK_BASE_URL}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      logger.error({ path, err: err.message }, 'paystack request failed');
      throw new HttpError(
        502,
        'GATEWAY_UNREACHABLE',
        'We couldn’t reach the payment provider. Please try again.',
      );
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status === false) {
      logger.warn({ path, status: res.status, message: data.message }, 'paystack error');
      throw new HttpError(
        502,
        'GATEWAY_ERROR',
        'The payment provider declined the request. Please try again.',
        { gateway: data.message },
      );
    }
    return data.data;
  };
  return {
    secretKey: key,
    mode: cfg.mode,
    initialize: (p) => call('POST', '/transaction/initialize', p),
    verify: (reference) => call('GET', `/transaction/verify/${encodeURIComponent(reference)}`),
    createCustomer: (p) => call('POST', '/customer', p),
    createDedicatedAccount: (p) => call('POST', '/dedicated_account', p),
    /** Nigerian banks: [{ name, code }] (withdrawals). */
    banks: () => call('GET', '/bank?country=nigeria&currency=NGN&perPage=200'),
    /** { account_name, account_number } or a GATEWAY_ERROR when the account doesn't exist. */
    resolveAccount: (accountNumber, bankCode) =>
      call(
        'GET',
        `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
      ),
    createRecipient: (p) =>
      call('POST', '/transferrecipient', { type: 'nuban', currency: 'NGN', ...p }),
    /** { transfer_code, status: pending | success | otp | failed } */
    transfer: (p) => call('POST', '/transfer', { source: 'balance', ...p }),
    /** [{ currency, balance }] in kobo: the merchant's settlement balance. */
    balance: () => call('GET', '/balance'),
  };
}

/** Webhook signature: HMAC-SHA512 of the raw body with the secret key. */
export function validSignature(rawBody, signature, secretKey) {
  if (!signature || !secretKey) return false;
  const expected = crypto.createHmac('sha512', secretKey).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
