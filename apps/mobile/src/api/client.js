import { Platform } from 'react-native';
import { API_BASE, APP_VERSION } from '../config';
import { getTokens, setTokens, clearTokens, getDeviceId, getTrustToken } from '../auth/storage';

/**
 * Error with the API's code, message and per-field messages. The server sends them as
 * { error: { code, message, details: { fields } } }; a bare `fields` is accepted too.
 */
export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = extra.details?.fields || extra.fields || {};
    this.details = extra;
  }
}

/** App-wide events the UI reacts to (update required, maintenance, signed out). */
const listeners = new Set();
export const onApiEvent = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const emit = (event) => listeners.forEach((fn) => fn(event));

let refreshing = null;

/**
 * No request waits forever: Android's HTTP client has no time limit of its own, so a dead
 * mobile connection would leave a spinner (or "Paying…") on screen indefinitely. Payments
 * are safe to retry after a timeout: each carries an Idempotency-Key.
 */
export const TIMEOUT_MS = 30_000;

async function fetchWithTimeout(url, { signal, ...init }, ms = TIMEOUT_MS) {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, ms);
  const forward = () => ctrl.abort();
  signal?.addEventListener?.('abort', forward);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (err) {
    if (timedOut) {
      throw new ApiError(0, 'TIMEOUT', 'The connection is too slow right now. Please try again.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', forward);
  }
}

async function headers(extra = {}) {
  const h = {
    Accept: 'application/json',
    'X-Client': 'mobile',
    'X-Platform': Platform.OS,
    'X-App-Platform': Platform.OS,
    'X-App-Version': APP_VERSION,
    'X-Device-Id': await getDeviceId(),
    ...extra,
  };
  const trust = await getTrustToken();
  if (trust) h['X-Device-Trust'] = trust;
  return h;
}

async function parse(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { error: { code: 'BAD_RESPONSE', message: 'Unexpected reply from the server.' } };
  }
}

/** Swap the refresh token for a new pair. One refresh at a time, shared by all callers. */
export function refreshSession() {
  refreshing ||= (async () => {
    try {
      const t = await getTokens();
      if (!t?.refreshToken) return false;
      const res = await fetchWithTimeout(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: await headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ refreshToken: t.refreshToken }),
      });
      const body = await parse(res);
      if (res.ok && body?.tokens) {
        await setTokens(body.tokens);
        return true;
      }
      // A stale token means another request already rotated it; anything else ends the session.
      if (body?.error?.code !== 'REFRESH_STALE') {
        await clearTokens();
        emit({ type: 'signedOut' });
      }
      return false;
    } catch {
      return false; // offline: keep the tokens and let the caller show a network error
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/**
 * Call the API. `body` objects are sent as JSON. Retries once after refreshing an expired
 * access token. Throws ApiError (status 0 = no connection).
 */
export async function api(
  path,
  {
    method = 'GET',
    body,
    signal,
    auth = true,
    retry = true,
    headers: extra = {},
    timeout = TIMEOUT_MS,
  } = {},
) {
  const t = auth ? await getTokens() : null;
  const h = await headers({
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...extra,
  });
  if (t?.accessToken) h.Authorization = `Bearer ${t.accessToken}`;
  let res;
  try {
    res = await fetchWithTimeout(
      `${API_BASE}${path}`,
      {
        method,
        headers: h,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal,
      },
      timeout,
    );
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', 'No connection. Check your internet and try again.');
  }
  if (res.status === 401 && auth && retry && t?.refreshToken && path !== '/auth/refresh') {
    if (await refreshSession())
      return api(path, { method, body, signal, auth, retry: false, headers: extra, timeout });
  }
  const data = await parse(res);
  if (res.ok) return data;
  const e = data?.error || {};
  const err = new ApiError(res.status, e.code || 'ERROR', e.message || 'Something went wrong.', e);
  if (res.status === 426) emit({ type: 'upgrade', minVersion: e.minVersion, message: err.message });
  if (res.status === 503 && e.code === 'MAINTENANCE')
    emit({ type: 'maintenance', message: err.message });
  throw err;
}
