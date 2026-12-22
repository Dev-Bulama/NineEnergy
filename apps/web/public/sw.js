/*
 * The Nine Energy service worker. Deliberately small:
 * - fingerprinted build files (/assets/*) and brand images are cached, so repeat visits are fast;
 * - pages and the API are never cached: balances, tokens and receipts always come from the
 *   server, and each page keeps its own security headers and admin-added scripts;
 * - when a page can't load because the device is offline, a simple offline page is shown;
 * - while the host restarts the app (a deploy, or a cold start), it answers 502/503/504 with its
 *   own bare error page; instead, a short "updating" page is shown that reloads by itself.
 */
const VERSION = 'nine-v2';
const RESTARTING = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>The Nine Energy</title>
<meta http-equiv="refresh" content="8"><style>body{margin:0;min-height:100vh;display:grid;
place-items:center;font-family:system-ui,sans-serif;background:#f7f7f5;color:#1a1a1a;padding:24px;
box-sizing:border-box}main{max-width:420px;text-align:center}h1{font-size:22px;margin:0 0 8px}
p{color:#555;line-height:1.5;margin:0}</style></head><body><main><h1>Updating…</h1>
<p>We’re making The Nine Energy better. This page will reload by itself in a few seconds.</p>
</main></body></html>`;
const OFFLINE = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll([OFFLINE, '/brand/emblem.svg']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(
        (res) =>
          [502, 503, 504].includes(res.status)
            ? new Response(RESTARTING, {
                status: 503,
                headers: {
                  'Content-Type': 'text/html; charset=utf-8',
                  'Cache-Control': 'no-store',
                },
              })
            : res,
        () => caches.match(OFFLINE),
      ),
    );
    return;
  }
  // Brand images can change between releases: show the cached copy, refresh it in the background.
  if (url.pathname.startsWith('/brand/')) {
    event.respondWith(
      caches.open(VERSION).then((c) =>
        c.match(req).then((hit) => {
          const fresh = fetch(req)
            .then((res) => {
              if (res.ok) c.put(req, res.clone());
              return res;
            })
            .catch(() => hit || Response.error());
          return hit || fresh;
        }),
      ),
    );
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
