/**
 * Entry point. hPanel (LiteSpeed / Passenger) may load this with require(), so there is no
 * top-level await here. A configuration problem doesn't crash-loop the app (which the host shows
 * as a bare 503): the server stays up, answers with a "being set up" page, and the log says what
 * to fix. `npm run preflight` gives the full checklist.
 */
import http from 'node:http';

globalThis.__NINE_SOFT_CONFIG__ = true;

import('./boot.js').catch((err) => {
  if (err?.name !== 'ConfigError') {
    console.error(err);
    process.exit(1);
  }
  startSetupPage();
});

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>The Nine Energy</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;
background:#f7f7f5;color:#1a1a1a;padding:24px;box-sizing:border-box}main{max-width:420px;text-align:center}
h1{font-size:22px;margin:0 0 8px}p{color:#555;line-height:1.5;margin:0}</style></head>
<body><main><h1>We’ll be right back</h1><p>The Nine Energy is being set up. Please check again in a few minutes.</p></main></body></html>`;

function startSetupPage() {
  const port = Number(process.env.PORT) || 4000;
  console.error(
    `Configuration problem (see above). Serving a "being set up" page on :${port} until it is fixed and the app is restarted. Run \`npm run preflight\` for details.`,
  );
  http
    .createServer((req, res) => {
      const api = (req.url || '').startsWith('/api/');
      res.writeHead(503, {
        'Content-Type': api ? 'application/json' : 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Retry-After': '120',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(
        api
          ? JSON.stringify({
              error: { code: 'NOT_CONFIGURED', message: 'The service is being set up.' },
            })
          : PAGE,
      );
    })
    .listen(port);
}
