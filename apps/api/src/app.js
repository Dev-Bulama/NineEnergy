import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import pinoHttp from 'pino-http';
import { API_PREFIX } from '@nine/shared';
import { env } from './config/env.js';
import { logger as defaultLogger, redactUrl, serializeErr } from './lib/logger.js';
import { requestId } from './middleware/requestId.js';
import { errTag } from './lib/dbErrors.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';
import { publicRouter } from './routes/public.js';
import { authRouter } from './routes/auth.js';
import { accountRouter } from './routes/account.js';
import { adminRouter } from './routes/admin.js';
import { adminUsersRouter } from './routes/adminUsers.js';
import { adminTransactionsRouter } from './routes/adminTransactions.js';
import { adminPromotionsRouter } from './routes/adminPromotions.js';
import { adminSupportRouter } from './routes/adminSupport.js';
import { adminNotificationsRouter } from './routes/adminNotifications.js';
import { adminReportsRouter } from './routes/adminReports.js';
import { adminSystemRouter } from './routes/adminSystem.js';
import { useMessageLog } from './messaging/index.js';
import { platformGuards } from './middleware/platform.js';
import { auditCoverage } from './middleware/auditCoverage.js';
import { contentRouter } from './routes/content.js';
import { adminCmsRouter } from './routes/adminCms.js';
import { adminCareersRouter } from './routes/adminCareers.js';
import { blogRouter } from './routes/blog.js';
import { partnersRouter } from './routes/partners.js';
import { adminUserImportsRouter } from './routes/adminUserImports.js';
import { reviewsRouter } from './routes/reviews.js';
import { adminMessagesRouter } from './routes/adminMessages.js';
import { chatOrdersRouter } from './routes/chatOrders.js';
import { adminScriptsRouter } from './routes/adminScripts.js';
import { resellerRouter } from './routes/reseller.js';
import { developerRouter } from './routes/developer.js';
import { adminResellersRouter } from './routes/adminResellers.js';
import { bulkRouter } from './routes/bulk.js';
import { gasOilRouter } from './routes/gasOil.js';
import {
  activeScripts,
  scriptsForPath,
  cspAdditions,
  pageInjection,
  needsConsent,
  hasConsent,
  recordReport,
} from './content/scripts.js';
import { scriptSurface } from '@nine/shared/scripts';
import { devRouter } from './routes/dev.js';
import { walletRouter } from './routes/wallet.js';
import { adminWalletRouter } from './routes/adminWallet.js';
import { withdrawalsRouter } from './routes/withdrawals.js';
import { marketersRouter } from './routes/marketers.js';
import { giftShopRouter } from './routes/giftshop.js';
import { starsRouter } from './routes/stars.js';
import { careerApplicationsRouter } from './routes/careerApplications.js';
import { internalRouter } from './routes/internal.js';
import { purchasesRouter } from './routes/purchases.js';
import { adminVtpassRouter } from './routes/adminVtpass.js';
import { meRouter } from './routes/me.js';
import { userRouter } from './routes/user.js';
import { receiveVtpassWebhook, processVtpassWebhook } from './vtpass/webhook.js';
import { MEDIA_DIR } from './catalogue/importer.js';
import { handlePaystackWebhook } from './wallet/funding.js';
import { authenticate } from './middleware/auth.js';
import { csrfProtection } from './middleware/csrf.js';
import { resolveMeta, createHtmlRenderer, buildSitemap, buildRobots } from './services/seo.js';

/**
 * Build the Express app. Dependencies are injected so tests can swap them.
 * @param {{ db: import('knex').Knex, logger?: import('pino').Logger, webDistDir?: string,
 *   limits?: Record<string, {windowMs:number, limit:number}> }} deps
 */
export function createApp({ db, logger = defaultLogger, webDistDir = env.webDistDir, limits }) {
  // Turnstile keys can be added in the admin panel at any time, so its origin is always allowed.
  const turnstile = ['https://challenges.cloudflare.com'];
  // Google Identity Services ("Continue with Google"): its script, button frame and styles.
  const google = ['https://accounts.google.com'];
  const app = express();
  useMessageLog(db);
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY); // proxy hops in front (hPanel: 1)

  app.use(requestId());
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      autoLogging: { ignore: (req) => req.url === `${API_PREFIX}/health` },
      // One compact line per request: no response headers (the CSP alone is ~1 KB) and only
      // the request headers worth keeping. Secrets are redacted in lib/logger.js regardless.
      serializers: {
        req: (req) => ({
          id: req.id,
          method: req.method,
          url: redactUrl(req.url),
          ip: req.remoteAddress,
          userAgent: req.headers?.['user-agent'],
        }),
        res: (res) => ({ statusCode: res.statusCode }),
        err: serializeErr,
      },
    }),
  );
  // Admin › Content previews banners in an iframe of the app's own /preview/banner page; that
  // one page may be framed by this site, nothing else may be framed at all.
  const framedBySelf = (req) => req.path === '/preview/banner';

  // Admin-added scripts (Stage 9): work out which run on this page before the security policy
  // is written, so the policy allows exactly those and nothing more. Pages only (no file
  // extension); API responses and files keep the base policy. Fails closed: no scripts.
  const isPage = (req) =>
    req.method === 'GET' &&
    !req.path.startsWith(`${API_PREFIX}/`) &&
    !req.path.startsWith('/internal/') &&
    !/\.[a-z0-9]+$/i.test(req.path);
  app.use(async (req, res, next) => {
    res.locals.scripts = { list: [], here: [], csp: cspAdditions([]) };
    if (isPage(req)) {
      try {
        const all = await activeScripts(db);
        // Analytics and other tracking scripts wait for cookie consent (NDPA); chat stays.
        const list = all.filter((s) => !needsConsent(s) || hasConsent(req));
        const here = scriptsForPath(list, req.path);
        res.locals.scripts = {
          list,
          here,
          csp: cspAdditions(here),
          consent: all.some(needsConsent),
        };
      } catch (err) {
        // Usually a database hiccup: the page is served with the last scripts we know of.
        req.log?.warn({ err }, `scripts unavailable${errTag(err)}`);
      }
    }
    next();
  });
  const extra = (dir) => (_req, res) => res.locals.scripts.csp[dir].join(' ');
  app.use(
    helmet({
      xFrameOptions: false,
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'img-src': ["'self'", 'data:', 'blob:', extra('img')],
          'font-src': ["'self'", 'data:', extra('font')],
          'script-src': ["'self'", ...turnstile, ...google, extra('script')],
          'frame-src': ["'self'", ...turnstile, ...google, extra('frame')],
          'style-src': ["'self'", "'unsafe-inline'", ...google, extra('style')],
          'connect-src': ["'self'", ...google, extra('connect')],
          'media-src': ["'self'", extra('media')],
          'frame-ancestors': [(req) => (framedBySelf(req) ? "'self'" : "'none'")],
          'object-src': ["'none'"],
          // Blocked loads are counted so Admin › Chatbot & scripts can show what a script needs.
          'report-uri': [`${API_PREFIX}/csp-report`],
        },
      },
      hsts: env.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use((req, res, next) => {
    if (!framedBySelf(req)) res.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.corsOrigins.includes(origin)),
      credentials: true,
    }),
  );
  app.use(compression());
  // Personal API responses must never be stored by a CDN or the host's cache (hPanel/LiteSpeed).
  // Routes that are safe to cache set their own Cache-Control, which replaces this one.
  app.use(API_PREFIX, (_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });

  // Payment webhooks need the raw body for signature checks, so they're mounted before the
  // JSON parser and outside CSRF (they authenticate by HMAC signature instead).
  app.post(
    `${API_PREFIX}/webhooks/paystack`,
    rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false }),
    express.raw({ type: '*/*', limit: '256kb' }),
    async (req, res) => {
      const out = await handlePaystackWebhook(db, {
        rawBody: Buffer.isBuffer(req.body) ? req.body : Buffer.from(''),
        signature: req.get('x-paystack-signature'),
        ip: req.ip,
      });
      res.status(out.httpStatus).json({ status: out.status });
    },
  );

  // VTpass callbacks are unsigned: store, acknowledge at once, then settle by requery.
  app.post(
    `${API_PREFIX}/webhooks/vtpass`,
    rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false }),
    express.raw({ type: '*/*', limit: '256kb' }),
    async (req, res) => {
      const event = await receiveVtpassWebhook(db, {
        rawBody: Buffer.isBuffer(req.body) ? req.body : Buffer.from(''),
        ip: req.ip,
      });
      res.json({ response: 'success' });
      setImmediate(() => processVtpassWebhook(db, event).catch(() => {}));
    },
  );

  // Browsers report what the security policy blocked. Unauthenticated, so tightly limited.
  app.post(
    `${API_PREFIX}/csp-report`,
    rateLimit({
      windowMs: 60_000,
      limit: env.isTest ? 10_000 : 60,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    }),
    express.json({
      type: ['application/csp-report', 'application/reports+json', 'application/json'],
      limit: '16kb',
    }),
    async (req, res) => {
      await recordReport(db, req.body).catch((err) => req.log?.warn({ err }, 'csp report'));
      res.status(204).end();
    },
  );

  // Service logos cached from VTpass.
  app.use('/media', express.static(MEDIA_DIR, { maxAge: '7d', fallthrough: false, index: false }));

  // File uploads arrive as base64 JSON and get larger body limits than everything else.
  const bigJson = express.json({ limit: '15mb' });
  const uploadJson = express.json({ limit: '8mb' }); // avatars, ticket files
  const json = express.json({ limit: '1mb' });
  const UPLOAD_PATHS = [
    `${API_PREFIX}/account/avatar`,
    `${API_PREFIX}/support/tickets`,
    `${API_PREFIX}/admin/tickets`,
    `${API_PREFIX}/careers/`, // job applications with a CV
  ];
  app.use((req, res, next) => {
    if (
      req.path === `${API_PREFIX}/admin/vtpass/imports/file` ||
      req.path === `${API_PREFIX}/admin/banners/images` ||
      req.path === `${API_PREFIX}/admin/blog/images` ||
      req.path === `${API_PREFIX}/admin/users/imports`
    )
      return bigJson(req, res, next);
    if (UPLOAD_PATHS.some((p) => req.path.startsWith(p))) return uploadJson(req, res, next);
    return json(req, res, next);
  });
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.use(
    rateLimit({
      windowMs: 60_000,
      limit: env.isTest ? 10_000 : 300,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, slow down.' } },
    }),
  );
  api.use(healthRouter({ db }));
  api.use(authenticate({ db }));
  api.use(csrfProtection());
  api.use(platformGuards({ db }));
  api.use(auditCoverage({ logger }));
  api.use(publicRouter({ db }));
  api.use(contentRouter({ db }));
  api.use(adminCmsRouter({ db }));
  api.use(adminCareersRouter({ db }));
  api.use(blogRouter({ db }));
  api.use(partnersRouter({ db }));
  api.use(reviewsRouter({ db }));
  api.use(adminMessagesRouter({ db }));
  api.use(chatOrdersRouter({ db }));
  api.use(adminScriptsRouter({ db }));
  api.use(gasOilRouter({ db }));
  api.use(resellerRouter({ db }));
  api.use(developerRouter({ db }));
  api.use(adminResellersRouter({ db }));
  api.use(authRouter({ db, limits }));
  api.use(accountRouter({ db, limits }));
  api.use(adminRouter({ db }));
  api.use(adminUserImportsRouter({ db })); // before /admin/users/:id
  api.use(adminUsersRouter({ db }));
  api.use(adminTransactionsRouter({ db }));
  api.use(adminPromotionsRouter({ db }));
  api.use(adminSupportRouter({ db }));
  api.use(adminNotificationsRouter({ db }));
  api.use(walletRouter({ db, limits }));
  api.use(adminWalletRouter({ db }));
  api.use(withdrawalsRouter({ db, limits }));
  api.use(marketersRouter({ db }));
  api.use(giftShopRouter({ db }));
  api.use(starsRouter({ db }));
  api.use(careerApplicationsRouter({ db, limits }));
  api.use(purchasesRouter({ db, limits }));
  api.use(bulkRouter({ db, limits }));
  api.use(adminVtpassRouter({ db }));
  api.use(adminReportsRouter({ db }));
  api.use(adminSystemRouter({ db }));
  api.use(meRouter({ db, limits }));
  api.use(userRouter({ db, limits }));
  if (!env.isProd) api.use(devRouter());
  api.use(notFound);
  app.use(API_PREFIX, api);
  app.use(internalRouter({ db }));

  app.get('/robots.txt', (_req, res) => res.type('text/plain').send(buildRobots(env.APP_URL)));
  app.get('/sitemap.xml', async (_req, res) => {
    res
      .type('application/xml')
      .set('Cache-Control', 'public, max-age=3600')
      .send(await buildSitemap(db, env.APP_URL));
  });

  // App links: let https://<site>/app/... open the installed app (Android App Links, iOS
  // Universal Links). Served only once the signing fingerprint / team ID are configured.
  const APP_ID = 'com.thenineenergy.app';
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const prints = env.ANDROID_CERT_SHA256.split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
    if (!prints.length) return res.status(404).json([]);
    res.set('Cache-Control', 'public, max-age=3600').json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: APP_ID,
          sha256_cert_fingerprints: prints,
        },
      },
    ]);
  });
  app.get('/.well-known/apple-app-site-association', (_req, res) => {
    const team = env.IOS_TEAM_ID.trim();
    if (!/^[A-Z0-9]{10}$/.test(team)) return res.status(404).json({});
    res.set('Cache-Control', 'public, max-age=3600').json({
      applinks: { details: [{ appIDs: [`${team}.${APP_ID}`], components: [{ '/': '/app/*' }] }] },
    });
  });

  // The chat page the mobile apps open (when the chatbot is switched on for it).
  app.get('/chat-widget', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { here } = res.locals.scripts;
    if (!here.length)
      return res
        .status(404)
        .type('html')
        .send(chatPage('<p>Chat isn’t available right now.</p>', ''));
    const at = (pos) =>
      here
        .filter((s) => s.position === pos)
        .map((s) => s.code)
        .join('\n');
    res.type('html').send(chatPage('<p>The chat opens in a moment…</p>', at('body'), at('head')));
  });

  // Serve the built web SPA (public site, /app, /admin) with client-side routing fallback.
  // Public routes get per-page <title>/description/OG tags injected server-side for SEO.
  const indexHtml = path.join(webDistDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    const render = createHtmlRenderer(indexHtml, { appUrl: env.APP_URL });
    app.use(
      '/assets',
      // A missing build file is a 404, never the app page (old chunk names after a redeploy).
      express.static(path.join(webDistDir, 'assets'), {
        immutable: true,
        maxAge: '1y',
        fallthrough: false,
      }),
    );
    app.use(
      express.static(webDistDir, {
        index: false,
        maxAge: '1h',
        // The service worker and manifest must update as soon as a release ships.
        setHeaders: (res, file) => {
          if (/[/\\](sw\.js|manifest\.webmanifest|offline\.html)$/.test(file))
            res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    app.get('/{*splat}', async (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/internal/')) return next();
      // Files that don't exist (anything with an extension) are 404s, not the app page.
      if (/\.[a-z0-9]{1,8}$/i.test(req.path)) return next();
      const meta = await resolveMeta(db, req.path);
      res.setHeader('Cache-Control', 'no-cache');
      const { list, here, consent } = res.locals.scripts;
      res
        .type('html')
        .send(render(meta, pageInjection(list, here, scriptSurface(req.path), { consent })));
    });
  }

  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}

/** Minimal page hosting the chatbot for the mobile apps' WebView. */
function chatPage(message, body, head = '') {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Chat | The Nine Energy</title>
    <style>html,body{margin:0;min-height:100%;background:#0a0a0a;color:#fff;font:16px/1.5 system-ui,sans-serif}main{padding:24px}h1{font-size:20px;margin:0 0 8px}</style>
${head}
  </head>
  <body>
    <main><h1>Chat with The Nine Energy</h1>${message}</main>
${body}
  </body>
</html>`;
}
