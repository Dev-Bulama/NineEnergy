import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { contactSchema } from '@nine/shared';
import { env } from '../config/env.js';
import { HttpError } from '../lib/errors.js';
import { bootstrapPayload } from '../services/bootstrap.js';
import {
  getPublicSettings,
  getBlockGroup,
  getPage,
  getFaqs,
  getServicePages,
  getOpenings,
  getOpening,
} from '../services/content.js';

const SLUG = /^[a-z0-9-]{1,120}$/;
const GROUPS = new Set(['landing', 'services', 'footer']);

/** Public, unauthenticated content endpoints used by web and mobile. */
export function publicRouter({ db }) {
  const r = Router();
  // Admin edits must show immediately, so clients always revalidate; Express's ETag turns
  // unchanged responses into cheap 304s.
  const cache = (res) => res.set('Cache-Control', 'no-cache');

  r.get('/bootstrap', async (_req, res) => {
    cache(res).json(bootstrapPayload(await getPublicSettings(db)));
  });

  r.get('/cms/blocks/:group', async (req, res) => {
    if (!GROUPS.has(req.params.group))
      throw new HttpError(404, 'NOT_FOUND', 'Unknown content group');
    cache(res).json(await getBlockGroup(db, req.params.group));
  });

  r.get('/cms/pages/:slug', async (req, res) => {
    if (!SLUG.test(req.params.slug)) throw new HttpError(404, 'NOT_FOUND', 'Page not found');
    const page = await getPage(db, req.params.slug);
    if (!page) throw new HttpError(404, 'NOT_FOUND', 'Page not found');
    cache(res).json(page);
  });

  r.get('/services/pages', async (_req, res) => {
    cache(res).json(await getServicePages(db));
  });

  r.get('/faqs', async (_req, res) => {
    cache(res).json(await getFaqs(db));
  });

  r.get('/careers', async (_req, res) => {
    cache(res).json({ items: await getOpenings(db) });
  });

  r.get('/careers/:slug', async (req, res) => {
    const job = SLUG.test(req.params.slug) ? await getOpening(db, req.params.slug) : null;
    if (!job) throw new HttpError(404, 'NOT_FOUND', 'This role isn’t open any more.');
    cache(res).json(job);
  });

  r.post(
    '/contact',
    rateLimit({
      windowMs: 10 * 60_000,
      limit: env.isTest ? 1000 : 5,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: {
        error: { code: 'RATE_LIMITED', message: 'Too many messages. Please try again later.' },
      },
    }),
    async (req, res) => {
      const data = contactSchema.parse(req.body);
      if (data.website) return res.status(202).json({ ok: true }); // silently drop bots
      await db('contact_messages').insert({
        name: data.name,
        email: data.email,
        phone: data.phone || null,
        subject: data.subject,
        message: data.message,
        ip: req.ip,
        user_agent: String(req.get('user-agent') || '').slice(0, 300),
      });
      res
        .status(201)
        .json({ ok: true, message: 'Thanks! Our support team will get back to you shortly.' });
    },
  );

  return r;
}
