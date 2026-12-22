import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { api } from './api.js';

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const hostPage = (status) =>
  new Response('<html>Service Unavailable</html>', {
    status,
    headers: { 'Content-Type': 'text/html' },
  });

let calls;
function mockFetch(responses) {
  calls = [];
  globalThis.fetch = vi.fn(async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', headers: init.headers || {} });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next(url, init) : next;
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  document.cookie = 'nine_csrf=tok-aaaaaaaaaaaaaaaaaaaaaaaa; path=/';
});
afterEach(() => vi.useRealTimers());

describe('api client resilience', () => {
  it('waits through a host restart (503 page, dropped connection) on reads', async () => {
    mockFetch([hostPage(503), new TypeError('Failed to fetch'), json(200, { ok: true })]);
    const p = api('/wallet');
    await vi.runAllTimersAsync();
    expect(await p).toEqual({ ok: true });
    expect(calls).toHaveLength(3);
  });

  it('never repeats a purchase when the host answers 503', async () => {
    mockFetch([hostPage(503)]);
    const p = api('/orders', { method: 'POST', body: { amount: 1 } }).catch((e) => e);
    await vi.runAllTimersAsync();
    expect((await p).status).toBe(503);
    expect(calls.filter((c) => c.url.endsWith('/orders'))).toHaveLength(1);
  });

  it('does not retry the app’s own 503 (maintenance, provider not connected)', async () => {
    mockFetch([json(503, { error: { code: 'MAINTENANCE', message: 'Back soon' } })]);
    const p = api('/wallet').catch((e) => e);
    await vi.runAllTimersAsync();
    expect((await p).code).toBe('MAINTENANCE');
    expect(calls).toHaveLength(1);
  });

  it('recovers from a stale CSRF token: renews it and sends once more', async () => {
    mockFetch([
      json(403, { error: { code: 'CSRF_FAILED' } }),
      () => {
        document.cookie = 'nine_csrf=tok-bbbbbbbbbbbbbbbbbbbbbbbb; path=/';
        return json(200, { csrfToken: 'tok-bbbbbbbbbbbbbbbbbbbbbbbb' });
      },
      json(200, { saved: true }),
    ]);
    const p = api('/account/profile', { method: 'PUT', body: { firstName: 'A' } });
    await vi.runAllTimersAsync();
    expect(await p).toEqual({ saved: true });
    expect(calls[1].url).toMatch(/\/auth\/csrf\?renew=1$/);
    expect(calls[2].headers['X-CSRF-Token']).toBe('tok-bbbbbbbbbbbbbbbbbbbbbbbb');
  });

  it('other 403s are passed to the page unchanged', async () => {
    mockFetch([json(403, { error: { code: 'FORBIDDEN', message: 'No access' } })]);
    const p = api('/admin/users').catch((e) => e);
    await vi.runAllTimersAsync();
    expect((await p).code).toBe('FORBIDDEN');
    expect(calls).toHaveLength(1);
  });
});
