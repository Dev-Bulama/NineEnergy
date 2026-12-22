const BASE = import.meta.env.VITE_API_BASE || '/api/v1';
export const API_BASE = BASE;
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.details = body?.error?.details;
  }
  /** Field-level messages from a 422/409 response: { email: '…' } */
  get fields() {
    return this.details?.fields || {};
  }
}

function readCookie(name) {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

async function ensureCsrf(renew = false) {
  if (!renew && readCookie('nine_csrf')) return;
  await fetch(`${BASE}/auth/csrf${renew ? '?renew=1' : ''}`, { credentials: 'include' });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * While the host restarts the app (a deploy, or a cold start after idling) it answers with its
 * own 502/503/504 page, or the connection drops. Reads wait and try again for a few seconds.
 * Only GETs: a payment or purchase is never sent twice from here.
 */
const hostUnavailable = (res) =>
  [502, 503, 504].includes(res.status) &&
  !(res.headers.get('content-type') || '').includes('application/json');

async function sendWithRetry(path, opts = {}) {
  const method = opts.method || 'GET';
  if (!SAFE.has(method)) return send(path, opts);
  for (const delay of [1000, 2000, 4000, 0]) {
    try {
      const res = await send(path, opts);
      if (!delay || !hostUnavailable(res)) return res;
    } catch (err) {
      if (!delay || opts.signal?.aborted) throw err;
    }
    await wait(delay);
  }
}

// One refresh at a time per tab; concurrent 401s wait for the same promise.
let refreshing = null;
let onSessionEnded = () => {};
export function setSessionEndedHandler(fn) {
  onSessionEnded = fn;
}

async function refreshSession() {
  refreshing ??= (async () => {
    try {
      const res = await send('/auth/refresh', { method: 'POST' });
      // REFRESH_STALE: another tab rotated first — its new cookies are already in the jar.
      return res.ok || (await res.json().catch(() => ({})))?.error?.code === 'REFRESH_STALE';
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

async function send(path, { method = 'GET', body, headers, signal, keepalive } = {}) {
  if (!SAFE.has(method)) await ensureCsrf();
  const csrf = readCookie('nine_csrf');
  return fetch(`${BASE}${path}`, {
    method,
    signal,
    keepalive,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(!SAFE.has(method) && csrf ? { 'X-CSRF-Token': csrf } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

const NO_REFRESH = /^\/auth\/(login|signup|refresh|logout|2fa\/verify|password\/)/;

/**
 * JSON client for /api/v1. Sends cookies + CSRF header; on 401 it refreshes the session once
 * and retries. If the refresh fails, the session-ended handler runs (redirect to /login).
 */
export async function api(path, opts = {}) {
  let res = await sendWithRetry(path, opts);
  if (res.status === 401 && !NO_REFRESH.test(path)) {
    if (await refreshSession()) res = await sendWithRetry(path, opts);
    else onSessionEnded();
  }
  // A stale or cleared CSRF cookie (another tab, browser privacy settings): the server refused
  // before doing anything, so get a fresh token and send once more.
  if (
    res.status === 403 &&
    (
      await res
        .clone()
        .json()
        .catch(() => null)
    )?.error?.code === 'CSRF_FAILED'
  ) {
    await ensureCsrf(true);
    res = await send(path, opts);
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

/**
 * Download a file from the API (statements). Same refresh-once behaviour as `api`, then
 * saves the response through a temporary object URL.
 */
export async function apiDownload(path, fallbackName) {
  let res = await sendWithRetry(path, { headers: { Accept: '*/*' } });
  if (res.status === 401) {
    if (await refreshSession()) res = await sendWithRetry(path, { headers: { Accept: '*/*' } });
    else onSessionEnded();
  }
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  const name =
    /filename="?([^";]+)"?/.exec(res.headers.get('content-disposition') || '')?.[1] || fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}
