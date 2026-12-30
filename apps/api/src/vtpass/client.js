import { env } from '../config/env.js';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { getIntegration } from '../integrations/store.js';

export const BASE_URLS = {
  sandbox: 'https://sandbox.vtpass.com/api/',
  live: 'https://vtpass.com/api/',
  live_api_service: 'https://api-service.vtpass.com/api/',
};

/**
 * VTpass's account-level refusals (documentation/response-codes), in words an admin can act on.
 * Anything else falls back to VTpass's own description, so the admin sees the real reason.
 */
const REFUSALS = {
  '021': 'VTpass says your account is locked. Contact VTpass support.',
  '022': 'VTpass says your account is suspended. Contact VTpass support.',
  '023':
    'VTpass hasn’t switched on API access for your account yet. Ask VTpass support to activate it.',
  '024': 'VTpass says your account is inactive. Contact VTpass support.',
  '027':
    'VTpass refused this server’s IP address: it isn’t whitelisted. Send the server IP to VTpass support and ask them to whitelist it.',
  '028':
    'This product isn’t whitelisted on your VTpass account. Whitelist it in your VTpass dashboard.',
  '083': 'VTpass had a system error. Try again in a few minutes.',
};
export function vtpassRefusal(data, fallback) {
  const code = data?.code != null ? String(data.code).padStart(3, '0') : '';
  const said = data?.response_description || data?.message || data?.content?.errors;
  if (REFUSALS[code]) return { code, message: REFUSALS[code] };
  if (said && typeof said === 'string')
    return { code, message: `VTpass said: ${said}${code ? ` (code ${code})` : ''}` };
  return { code, message: fallback };
}

/** A provider call that never produced a usable answer (timeout, network, bad JSON). */
export class ProviderNoResponse extends Error {
  constructor(message, cause) {
    super(message);
    this.code = 'PROVIDER_NO_RESPONSE';
    this.cause = cause;
  }
}

/**
 * JSON.parse that keeps whole numbers too large for a JS number as their exact digits. An
 * electricity token or PIN sent as an unquoted number would otherwise lose its last digits.
 */
export function parseProviderJson(text) {
  return JSON.parse(text, (_key, value, context) =>
    typeof value === 'number' &&
    !Number.isSafeInteger(value) &&
    /^-?\d+$/.test(context?.source || '')
      ? context.source
      : value,
  );
}

export function resolveBaseUrl(pub = {}) {
  if (pub.preset === 'custom' && pub.baseUrl)
    return pub.baseUrl.endsWith('/') ? pub.baseUrl : `${pub.baseUrl}/`;
  return BASE_URLS[pub.preset] || BASE_URLS.sandbox;
}

/**
 * VTpass REST client. GET requests send api-key + public-key, POST requests send
 * api-key + secret-key (https://vtpass.com/documentation/authentication/).
 * `cfgOverride` lets the admin "Test connection" try keys before saving them.
 */
export async function vtpass(db, cfgOverride) {
  const cfg = cfgOverride || (await getIntegration(db, 'vtpass'));
  if (!cfg.enabled || !cfg.secrets?.apiKey) {
    throw new HttpError(
      503,
      'PROVIDER_UNAVAILABLE',
      'This service is temporarily unavailable. Please try again later.',
    );
  }
  const base = resolveBaseUrl(cfg.public);
  const { apiKey, publicKey, secretKey } = cfg.secrets;

  const call = async (method, path, { query, body, timeoutMs = 15_000 } = {}) => {
    const url = new URL(path, base);
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
    const started = Date.now();
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: {
          'api-key': apiKey,
          ...(method === 'GET'
            ? { 'public-key': publicKey || '' }
            : { 'secret-key': secretKey || '' }),
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      logger.warn({ path, ms: Date.now() - started, err: err.name }, 'vtpass request failed');
      throw new ProviderNoResponse(
        err.name === 'TimeoutError' ? 'Timed out' : 'Network error',
        err,
      );
    }
    const text = await res.text();
    let data;
    try {
      data = parseProviderJson(text);
    } catch {
      logger.warn({ path, status: res.status }, 'vtpass returned non-JSON');
      throw new ProviderNoResponse(`Unexpected response (HTTP ${res.status})`);
    }
    logger.debug({ path, ms: Date.now() - started, code: data.code }, 'vtpass');
    if (res.status === 401 || String(data.code) === '087') {
      throw new HttpError(502, 'PROVIDER_AUTH', 'VTpass rejected the API keys.', {
        provider: data.response_description,
      });
    }
    return data;
  };

  const list = (data) => {
    if (data?.response_description === '000' || data?.code === '000') return data.content;
    const r = vtpassRefusal(data, 'VTpass returned an error.');
    throw new HttpError(502, 'PROVIDER_ERROR', r.message, {
      provider: data?.response_description,
      providerCode: r.code,
    });
  };

  return {
    mode: cfg.mode,
    baseUrl: base,
    balance: async () => {
      const d = await call('GET', 'balance');
      const b = d?.contents?.balance ?? d?.content?.balance;
      if (b === undefined) {
        const r = vtpassRefusal(d, 'Could not read the VTpass balance.');
        logger.warn({ code: r.code }, 'vtpass balance refused');
        throw new HttpError(502, 'PROVIDER_ERROR', r.message, { providerCode: r.code });
      }
      return Math.round(Number(b) * 100);
    },
    categories: async () => list(await call('GET', 'service-categories')),
    services: async (identifier) => list(await call('GET', 'services', { query: { identifier } })),
    variations: async (serviceID) =>
      list(await call('GET', 'service-variations', { query: { serviceID } })),
    verify: (body) => call('POST', 'merchant-verify', { body }),
    pay: (body) => call('POST', 'pay', { body, timeoutMs: env.VTPASS_TIMEOUT_MS }),
    requery: (requestId) =>
      call('POST', 'requery', {
        body: { request_id: requestId },
        timeoutMs: env.VTPASS_TIMEOUT_MS,
      }),
  };
}
