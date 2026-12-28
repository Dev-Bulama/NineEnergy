import { z } from 'zod';
import { imageUrls } from './images.js';
import { slugify } from './careers.js';

/**
 * Blog posts on /blog and in the app's "What's new". The body is plain text with a little
 * markup the website renders safely (never as HTML):
 *   ## Heading, ### Smaller heading, "- " bullets, "1. " numbered items, "> " a highlighted note,
 *   ![alt text](/media/…) an uploaded picture on its own line, [words](https://…) links and
 *   **bold** inside a paragraph. Blank lines separate paragraphs.
 */
const text = (max) => z.string().trim().min(1, 'Required').max(max);
const optional = (schema) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), schema.nullable());

export const COVER_KEY = /^banners\/[0-9a-f-]{36}$/;

export const postSchema = z
  .object({
    title: text(150),
    excerpt: text(300),
    body: text(50_000),
    category: optional(z.string().trim().max(60)).default(null),
    coverKey: optional(z.string().regex(COVER_KEY, 'Upload the picture again')).default(null),
    coverAlt: optional(z.string().trim().max(200)).default(null),
    authorName: optional(z.string().trim().max(100)).default(null),
    // Blank = now (when first published). A future date schedules the post.
    publishAt: optional(z.iso.datetime({ offset: true, message: 'Pick a date and time' })).default(
      null,
    ),
    isPublished: z.boolean(),
  })
  .strict();

const iso = (d) => (d ? new Date(d).toISOString() : null);

export const publicPost = (r, { withBody = true } = {}) => ({
  slug: r.slug,
  title: r.title,
  excerpt: r.excerpt,
  ...(withBody ? { body: r.body } : {}),
  category: r.category || null,
  cover: r.cover_key ? { ...imageUrls(r.cover_key), alt: r.cover_alt || '' } : null,
  author: r.author_name || 'The Nine Energy team',
  publishedAt: iso(r.published_at),
  updatedAt: iso(r.updated_at),
});

export const adminPost = (r) => ({
  id: Number(r.id),
  ...publicPost(r),
  coverKey: r.cover_key || null,
  coverAlt: r.cover_alt || '',
  authorName: r.author_name || '',
  category: r.category || '',
  isPublished: Boolean(r.is_published),
  state: !r.is_published
    ? 'draft'
    : r.published_at && new Date(r.published_at) > new Date()
      ? 'scheduled'
      : 'live',
  createdBy: r.creator_name || null,
});

/** A slug no other post uses (adds -2, -3, … when titles repeat). */
export async function uniquePostSlug(db, title, exceptId = null) {
  const base = slugify(title).replace(/^role$/, 'post');
  for (let n = 1; ; n += 1) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const q = db('blog_posts').where({ slug });
    if (exceptId) q.whereNot({ id: exceptId });
    if (!(await q.first('id'))) return slug;
  }
}

/** Posts readers can see: published, with a publish time that has come. */
export function livePosts(db) {
  return db('blog_posts').where({ is_published: true }).andWhere('published_at', '<=', new Date());
}

export const listQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(24).default(12),
  category: z.string().trim().max(60).optional(),
});

/** One page of live posts (newest first), without bodies, plus the categories in use. */
export async function listLivePosts(db, filters = {}) {
  const { page, limit, category } = listQuery.parse(filters);
  const base = livePosts(db).modify((q) => {
    if (category) q.where({ category });
  });
  const [{ n }] = await base.clone().count({ n: '*' });
  const rows = await base
    .clone()
    .orderBy([
      { column: 'published_at', order: 'desc' },
      { column: 'id', order: 'desc' },
    ])
    .limit(limit)
    .offset((page - 1) * limit);
  const categories = (
    await livePosts(db).whereNotNull('category').distinct('category').orderBy('category')
  ).map((c) => c.category);
  return {
    items: rows.map((r) => publicPost(r, { withBody: false })),
    page,
    pages: Math.max(1, Math.ceil(Number(n) / limit)),
    total: Number(n),
    categories,
  };
}

/** One live post with up to three others to read next, or null. */
export async function getLivePost(db, slug) {
  const row = await livePosts(db).where({ slug }).first();
  if (!row) return null;
  const more = await livePosts(db)
    .whereNot({ id: row.id })
    .orderBy([
      { column: 'published_at', order: 'desc' },
      { column: 'id', order: 'desc' },
    ])
    .limit(3);
  return { ...publicPost(row), more: more.map((r) => publicPost(r, { withBody: false })) };
}
