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
import { devRouter } from './routes/dev.js';
import { authenticate } from './middleware/auth.js';
import { csrfProtection } from './middleware/csrf.js';
import { captchaEnabled } from './auth/captcha.js';
import { resolveMeta, createHtmlRenderer, buildSitemap, buildRobots } from './services/seo.js';

/**
 * Build the Express app. Dependencies are injected so tests can swap them.
 * @param {{ db: import('knex').Knex, logger?: import('pino').Logger, webDistDir?: string,
 *   limits?: Record<string, {windowMs:number, limit:number}> }} deps
 */
export function createApp({ db, logger = defaultLogger, webDistDir = env.webDistDir, limits }) {
  const turnstile = captchaEnabled() ? ['https://challenges.cloudflare.com'] : [];
  const app = express();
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
  app.use(
    helmet({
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
          'frame-ancestors': ["'none'"],
          'object-src': ["'none'"],
        },
      },
      hsts: env.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.corsOrigins.includes(origin)),
      credentials: true,
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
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
  api.use(publicRouter({ db }));
  api.use(authRouter({ db, limits }));
  api.use(accountRouter({ db, limits }));
  api.use(adminRouter({ db }));
  if (!env.isProd) api.use(devRouter());
  api.use(notFound);
  app.use(API_PREFIX, api);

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
