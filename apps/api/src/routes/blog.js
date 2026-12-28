import express from 'express';
import { z } from 'zod';
import { requireStaff, requirePermission } from '../middleware/auth.js';
import { audit } from '../auth/audit.js';
import { HttpError } from '../lib/errors.js';
import { cached, invalidateContentCache } from '../services/content.js';
import { saveBannerImage, removeBannerImage, imageUrls } from '../content/images.js';
import {
  postSchema,
  adminPost,
  uniquePostSlug,
  listLivePosts,
  getLivePost,
  listQuery,
} from '../content/blog.js';

const SLUG = /^[a-z0-9-]{1,120}$/;

/** Public blog posts (website /blog, the app's "What's new"). */
export function getBlogPage(db, filters = {}) {
  const f = listQuery.parse(filters);
  return cached(`blog:${f.page}:${f.limit}:${f.category || ''}`, () => listLivePosts(db, f));
}
export function getBlogPost(db, slug) {
  return SLUG.test(slug || '') ? cached(`blog-post:${slug}`, () => getLivePost(db, slug)) : null;
}

export function blogRouter({ db }) {
  const r = express.Router();

  r.get('/blog', async (req, res) => {
    res.set('Cache-Control', 'no-cache').json(await getBlogPage(db, req.query));
  });
  r.get('/blog/:slug', async (req, res) => {
    const post = await getBlogPost(db, req.params.slug);
    if (!post) throw new HttpError(404, 'NOT_FOUND', 'This post isn’t available.');
    res.set('Cache-Control', 'no-cache').json(post);
  });

  // ── Admin › Content › Blog (content.manage) ───────────────────────────────
  const can = [requireStaff({ db }), requirePermission('content.manage')];
  const id = (req) => z.coerce.number().int().positive().parse(req.params.id);
  const select = () =>
    db('blog_posts as p')
      .leftJoin('users as u', 'u.id', 'p.created_by')
      .select('p.*', db.raw("CONCAT(u.first_name, ' ', u.last_name) as creator_name"));
  const find = async (postId) => {
    const row = await select().where('p.id', postId).first();
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'Post not found.');
    return row;
  };
  const columns = (p) => ({
    title: p.title,
    excerpt: p.excerpt,
    body: p.body,
    category: p.category,
    cover_key: p.coverKey,
    cover_alt: p.coverKey ? p.coverAlt : null,
    author_name: p.authorName,
    is_published: p.isPublished,
  });
  /** Delete an uploaded picture once no post uses it as a cover or in its text. */
  const dropIfUnused = async (key) => {
    if (!key) return;
    const used = await db('blog_posts')
      .where({ cover_key: key })
      .orWhere('body', 'like', `%/media/${key}/%`)
      .first('id');
    if (!used) await removeBannerImage(key);
  };

  r.get('/admin/blog', ...can, async (req, res) => {
    const { q } = z.object({ q: z.string().trim().max(100).optional() }).parse(req.query);
    const rows = await select()
      .modify((b) => {
        if (q)
          b.where((w) =>
            w.where('p.title', 'like', `%${q}%`).orWhere('p.category', 'like', `%${q}%`),
          );
      })
      .orderBy([
        { column: 'p.is_published', order: 'asc' },
        { column: 'p.published_at', order: 'desc' },
        { column: 'p.id', order: 'desc' },
      ])
      .limit(500);
    res.set('Cache-Control', 'no-store').json({ items: rows.map(adminPost) });
  });

  r.get('/admin/blog/:id', ...can, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(adminPost(await find(id(req))));
  });

  r.post('/admin/blog/images', ...can, async (req, res) => {
    const body = z
      .object({
        contentBase64: z.string().min(1).max(11_000_000),
        fileName: z.string().max(200).optional(),
      })
      .parse(req.body);
    const img = await saveBannerImage(body.contentBase64);
    await audit(db, req, {
      action: 'blog.image_upload',
      entityType: 'blog_image',
      entityId: img.key,
      after: { fileName: body.fileName || null, width: img.width, height: img.height },
    });
    res.status(201).json({ image: { ...img, urls: imageUrls(img.key) } });
  });

  r.post('/admin/blog', ...can, async (req, res) => {
    const p = postSchema.parse(req.body);
    const [newId] = await db('blog_posts').insert({
      ...columns(p),
      slug: await uniquePostSlug(db, p.title),
      published_at: p.isPublished ? (p.publishAt ? new Date(p.publishAt) : new Date()) : null,
      created_by: req.user.id,
      updated_by: req.user.id,
    });
    const row = await find(newId);
    await audit(db, req, {
      action: 'blog.create',
      entityType: 'blog_post',
      entityId: newId,
      after: { ...adminPost(row), body: undefined },
    });
    invalidateContentCache();
    res.status(201).json(adminPost(row));
  });

  r.put('/admin/blog/:id', ...can, async (req, res) => {
    const before = await find(id(req));
    const p = postSchema.parse(req.body);
    // The link stays the same once a post has been published (it may have been shared).
    const everPublished = Boolean(before.published_at);
    await db('blog_posts')
      .where({ id: before.id })
      .update({
        ...columns(p),
        slug: everPublished ? before.slug : await uniquePostSlug(db, p.title, before.id),
        published_at: p.publishAt
          ? new Date(p.publishAt)
          : before.published_at || (p.isPublished ? new Date() : null),
        updated_by: req.user.id,
        updated_at: db.fn.now(),
      });
    const after = await find(before.id);
    if (before.cover_key && before.cover_key !== after.cover_key)
      await dropIfUnused(before.cover_key);
    await audit(db, req, {
      action: 'blog.update',
      entityType: 'blog_post',
      entityId: before.id,
      before: { ...adminPost(before), body: undefined },
      after: { ...adminPost(after), body: undefined },
    });
    invalidateContentCache();
    res.json(adminPost(after));
  });

  r.delete('/admin/blog/:id', ...can, async (req, res) => {
    const before = await find(id(req));
    await db('blog_posts').where({ id: before.id }).del();
    await dropIfUnused(before.cover_key);
    await audit(db, req, {
      action: 'blog.delete',
      entityType: 'blog_post',
      entityId: before.id,
      before: { ...adminPost(before), body: undefined },
    });
    invalidateContentCache();
    res.status(204).end();
  });

  return r;
}
