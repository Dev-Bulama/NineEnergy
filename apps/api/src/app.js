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
import { logger as defaultLogger } from './lib/logger.js';
import { requestId } from './middleware/requestId.js';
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
import { devRouter } from './routes/dev.js';
import { walletRouter } from './routes/wallet.js';
import { adminWalletRouter } from './routes/adminWallet.js';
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
  const app = express();
  useMessageLog(db);
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // hPanel / reverse proxy in front

  app.use(requestId());
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      autoLogging: { ignore: (req) => req.url === `${API_PREFIX}/health` },
    }),
  );
  // Admin › Content previews banners in an iframe of the app's own /preview/banner page; that
  // one page may be framed by this site, nothing else may be framed at all.
  const framedBySelf = (req) => req.path === '/preview/banner';
  app.use(
    helmet({
      xFrameOptions: false,
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'img-src': ["'self'", 'data:', 'blob:'],
          'font-src': ["'self'", 'data:'],
          'script-src': ["'self'", ...turnstile],
          'frame-src': ["'self'", ...turnstile],
          'style-src': ["'self'", "'unsafe-inline'"],
          'connect-src': ["'self'"],
          'frame-ancestors': [(req) => (framedBySelf(req) ? "'self'" : "'none'")],
          'object-src': ["'none'"],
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

  // Service logos cached from VTpass.
  app.use('/media', express.static(MEDIA_DIR, { maxAge: '7d', fallthrough: false, index: false }));

  // File uploads arrive as base64 JSON and get larger body limits than everything else.
  const bigJson = express.json({ limit: '15mb' });
  const uploadJson = express.json({ limit: '8mb' }); // KYC documents, avatars, ticket files
  const json = express.json({ limit: '1mb' });
  const UPLOAD_PATHS = [
    `${API_PREFIX}/account/avatar`,
    `${API_PREFIX}/kyc/tier3`,
    `${API_PREFIX}/support/tickets`,
    `${API_PREFIX}/admin/tickets`,
  ];
  app.use((req, res, next) => {
    if (
      req.path === `${API_PREFIX}/admin/vtpass/imports/file` ||
      req.path === `${API_PREFIX}/admin/banners/images`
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
  api.use(authRouter({ db, limits }));
  api.use(accountRouter({ db, limits }));
  api.use(adminRouter({ db }));
  api.use(adminUsersRouter({ db }));
  api.use(adminTransactionsRouter({ db }));
  api.use(adminPromotionsRouter({ db }));
  api.use(adminSupportRouter({ db }));
  api.use(adminNotificationsRouter({ db }));
  api.use(walletRouter({ db, limits }));
  api.use(adminWalletRouter({ db }));
  api.use(purchasesRouter({ db, limits }));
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

  // Serve the built web SPA (public site, /app, /admin) with client-side routing fallback.
  // Public routes get per-page <title>/description/OG tags injected server-side for SEO.
  const indexHtml = path.join(webDistDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    const render = createHtmlRenderer(indexHtml, { appUrl: env.APP_URL });
    app.use(
      '/assets',
      express.static(path.join(webDistDir, 'assets'), { immutable: true, maxAge: '1y' }),
    );
    app.use(express.static(webDistDir, { index: false, maxAge: '1h' }));
    app.get('/{*splat}', async (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/internal/')) return next();
      const meta = await resolveMeta(db, req.path);
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(render(meta));
    });
  }

  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}
