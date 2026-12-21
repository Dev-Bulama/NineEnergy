import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { invalidateContentCache } from '../services/content.js';
import { DEFAULT_BLOCKS } from '../content/defaults.js';
import {
  BLOCK_KEYS,
  CORE_PAGES,
  PAGE_BLOCK_TYPES,
  itemTemplateFor,
  validateBlock,
  orderLike,
} from '../content/cms.js';

const LOCALE = 'en';
const text = (max) => z.string().trim().min(1, 'Required').max(max);

const pageBlock = z.discriminatedUnion('type', [
  ...['h2', 'h3', 'p', 'notice'].map((type) =>
    z.object({ type: z.literal(type), text: text(type === 'p' ? 4000 : 400) }).strict(),
  ),
  ...['ul', 'ol'].map((type) =>
    z
      .object({
        type: z.literal(type),
        items: z.array(text(600)).min(1, 'Add at least one item').max(60),
      })
      .strict(),
  ),
]);
const pageSchema = z
  .object({
    title: text(200),
    seoTitle: z.string().trim().max(200).nullable().optional(),
    seoDescription: z.string().trim().max(320).nullable().optional(),
    body: z.array(pageBlock).min(1, 'Add some content').max(200),
    isPublished: z.boolean(),
  })
  .strict();

const faqSchema = z
  .object({
    category: text(80),
    question: text(300),
    answer: text(4000),
    isPublished: z.boolean().default(true),
  })
  .strict();

const blockRow = (r) => ({
  key: r.key,
  content: orderLike(DEFAULT_BLOCKS[r.key], parseJson(r.content)),
  isPublished: Boolean(r.is_published),
  updatedAt: r.updated_at,
});
const pageRow = (r) => ({
  slug: r.slug,
  title: r.title,
  seoTitle: r.seo_title,
  seoDescription: r.seo_description,
  body: parseJson(r.body, []),
  isPublished: Boolean(r.is_published),
  updatedAt: r.updated_at,
  hasDraftNotice: parseJson(r.body, []).some((b) => b.type === 'notice'),
});
const faqRow = (r) => ({
  id: Number(r.id),
  category: r.category,
  question: r.question,
  answer: r.answer,
  sort: r.sort,
  isPublished: Boolean(r.is_published),
  updatedAt: r.updated_at,
});

/** Admin › Content › Site text: landing/footer blocks, the legal and about pages, FAQs. */
export function adminCmsRouter({ db }) {
  const r = express.Router();
  const can = [requireStaff({ db }), requirePermission('content.manage')];
  const changed = () => invalidateContentCache();

  r.get('/admin/cms', ...can, async (_req, res) => {
    const [blocks, pages] = await Promise.all([
      db('cms_blocks').where({ locale: LOCALE }).whereIn('key', BLOCK_KEYS),
      db('cms_pages').where({ locale: LOCALE }).orderBy('id'),
    ]);
    const byKey = Object.fromEntries(blocks.map((b) => [b.key, blockRow(b)]));
    res.set('Cache-Control', 'no-store').json({
      // Every editable block, in the order the site shows them; missing rows use the default.
      blocks: BLOCK_KEYS.map(
        (key) =>
          byKey[key] || { key, content: DEFAULT_BLOCKS[key], isPublished: true, updatedAt: null },
      ),
      templates: { 'landing.testimonials.items': itemTemplateFor('landing.testimonials.items') },
      pages: pages.map(pageRow).map(({ body, ...p }) => ({ ...p, blocks: body.length })),
      pageBlockTypes: PAGE_BLOCK_TYPES,
    });
  });

  r.put('/admin/cms/blocks/:key', ...can, async (req, res) => {
    const { key } = req.params;
    const { content } = z.object({ content: z.unknown() }).strict().parse(req.body);
    validateBlock(key, content);
    const before = await db('cms_blocks').where({ key, locale: LOCALE }).first();
    await db('cms_blocks')
      .insert({ key, locale: LOCALE, content: JSON.stringify(content), updated_by: req.user.id })
      .onConflict(['key', 'locale'])
      .merge(['content', 'updated_by', 'updated_at']);
    await audit(db, req, {
      action: 'cms.block.update',
      entityType: 'cms_block',
      entityId: key,
      before: before ? { content: parseJson(before.content) } : null,
      after: { content },
    });
    changed();
    res.json(blockRow(await db('cms_blocks').where({ key, locale: LOCALE }).first()));
  });

  r.post('/admin/cms/blocks/:key/reset', ...can, async (req, res) => {
    const { key } = req.params;
    if (!Object.hasOwn(DEFAULT_BLOCKS, key))
      throw new HttpError(404, 'NOT_FOUND', 'Unknown block.');
    const before = await db('cms_blocks').where({ key, locale: LOCALE }).first();
    const content = DEFAULT_BLOCKS[key];
    await db('cms_blocks')
      .insert({ key, locale: LOCALE, content: JSON.stringify(content), updated_by: req.user.id })
      .onConflict(['key', 'locale'])
      .merge(['content', 'updated_by', 'updated_at']);
    await audit(db, req, {
      action: 'cms.block.reset',
      entityType: 'cms_block',
      entityId: key,
      before: before ? { content: parseJson(before.content) } : null,
      after: { content },
    });
    changed();
    res.json(blockRow(await db('cms_blocks').where({ key, locale: LOCALE }).first()));
  });

  const findPage = async (slug) => {
    const row = await db('cms_pages').where({ slug, locale: LOCALE }).first();
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'Page not found.');
    return row;
  };

  r.get('/admin/cms/pages/:slug', ...can, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(pageRow(await findPage(req.params.slug)));
  });

  r.put('/admin/cms/pages/:slug', ...can, async (req, res) => {
    const before = await findPage(req.params.slug);
    const p = pageSchema.parse(req.body);
    if (!p.isPublished && CORE_PAGES.includes(before.slug) && before.slug !== 'about')
      throw new HttpError(
        422,
        'VALIDATION_ERROR',
        'Legal pages must stay published: the site and apps link to them.',
        { fields: { isPublished: 'Legal pages must stay published.' } },
      );
    await db('cms_pages')
      .where({ id: before.id })
      .update({
        title: p.title,
        seo_title: p.seoTitle || null,
        seo_description: p.seoDescription || null,
        body: JSON.stringify(p.body),
        is_published: p.isPublished,
        updated_by: req.user.id,
        updated_at: db.fn.now(),
      });
    const after = await findPage(before.slug);
    await audit(db, req, {
      action: 'cms.page.update',
      entityType: 'cms_page',
      entityId: before.slug,
      before: pageRow(before),
      after: pageRow(after),
    });
    changed();
    res.json(pageRow(after));
  });

  r.get('/admin/faqs', ...can, async (_req, res) => {
    const rows = await db('faqs').orderBy([{ column: 'sort' }, { column: 'id' }]);
    res.set('Cache-Control', 'no-store').json({ items: rows.map(faqRow) });
  });

  r.post('/admin/faqs', ...can, async (req, res) => {
    const f = faqSchema.parse(req.body);
    const [{ max }] = await db('faqs').max({ max: 'sort' });
    const [id] = await db('faqs').insert({
      category: f.category,
      question: f.question,
      answer: f.answer,
      is_published: f.isPublished,
      sort: Number(max || 0) + 10,
    });
    const row = await db('faqs').where({ id }).first();
    await audit(db, req, {
      action: 'faq.create',
      entityType: 'faq',
      entityId: id,
      after: faqRow(row),
    });
    changed();
    res.status(201).json(faqRow(row));
  });

  const findFaq = async (id) => {
    const row = await db('faqs').where({ id }).first();
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'FAQ not found.');
    return row;
  };
  const faqId = (req) => z.coerce.number().int().positive().parse(req.params.id);

  r.put('/admin/faqs/:id', ...can, async (req, res) => {
    const before = await findFaq(faqId(req));
    const f = faqSchema.parse(req.body);
    await db('faqs').where({ id: before.id }).update({
      category: f.category,
      question: f.question,
      answer: f.answer,
      is_published: f.isPublished,
      updated_at: db.fn.now(),
    });
    const after = await findFaq(before.id);
    await audit(db, req, {
      action: 'faq.update',
      entityType: 'faq',
      entityId: before.id,
      before: faqRow(before),
      after: faqRow(after),
    });
    changed();
    res.json(faqRow(after));
  });

  r.delete('/admin/faqs/:id', ...can, async (req, res) => {
    const before = await findFaq(faqId(req));
    await db('faqs').where({ id: before.id }).del();
    await audit(db, req, {
      action: 'faq.delete',
      entityType: 'faq',
      entityId: before.id,
      before: faqRow(before),
    });
    changed();
    res.status(204).end();
  });

  r.post('/admin/faqs/order', ...can, async (req, res) => {
    const { ids } = z
      .object({ ids: z.array(z.number().int().positive()).min(1).max(500) })
      .strict()
      .parse(req.body);
    const all = (await db('faqs').select('id')).map((x) => Number(x.id));
    if (
      ids.length !== all.length ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !all.includes(id))
    )
      throw new HttpError(422, 'VALIDATION_ERROR', 'Send every FAQ exactly once.');
    await db.transaction(async (trx) => {
      for (const [i, id] of ids.entries())
        await trx('faqs')
          .where({ id })
          .update({ sort: (i + 1) * 10 });
    });
    await audit(db, req, { action: 'faq.reorder', entityType: 'faq', after: { ids } });
    changed();
    const rows = await db('faqs').orderBy([{ column: 'sort' }, { column: 'id' }]);
    res.json({ items: rows.map(faqRow) });
  });

  return r;
}
