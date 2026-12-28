import { parseJson } from '../lib/json.js';
import { env } from '../config/env.js';
import { DEFAULT_SETTINGS } from '../content/defaults.js';
import { listOpenOpenings, publicOpening } from '../content/careers.js';

const TTL_MS = env.isTest ? 0 : 15_000;
const cache = new Map();

export async function cached(key, loader) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = await loader();
  if (TTL_MS > 0) cache.set(key, { value, expires: Date.now() + TTL_MS });
  return value;
}

/** Clear the in-process content cache (call after any CMS/settings write). */
export function invalidateContentCache() {
  cache.clear();
}

/** Public settings as a flat { key: value } object. */
export function getPublicSettings(db) {
  return cached('settings:public', async () => {
    const rows = await db('settings').where({ is_public: true }).select('key', 'value');
    // Shipped defaults fill keys a database hasn't been re-seeded with yet.
    const defaults = DEFAULT_SETTINGS.filter((d) => d.is_public).map((d) => [d.key, d.value]);
    const out = Object.fromEntries([...defaults, ...rows.map((r) => [r.key, parseJson(r.value)])]);
    // Only whether withdrawals are on is public (fees and limits stay private).
    const w = await db('settings').where({ key: 'withdrawals' }).first('value');
    const wDefault = DEFAULT_SETTINGS.find((d) => d.key === 'withdrawals')?.value;
    out['withdrawals.enabled'] = Boolean((w ? parseJson(w.value) : wDefault)?.enabled);
    // Gold Stars: only whether it's running is public.
    const g = await db('settings').where({ key: 'goldStars' }).first('value');
    out['goldStars.enabled'] = Boolean(g && parseJson(g.value)?.enabled);
    return out;
  });
}

/** Published blocks whose key starts with `${group}.` → { 'hero': {...}, 'services': [...] }. */
export function getBlockGroup(db, group, locale = 'en') {
  return cached(`blocks:${group}:${locale}`, async () => {
    const rows = await db('cms_blocks')
      .where({ locale, is_published: true })
      .andWhere('key', 'like', `${group}.%`)
      .select('key', 'content');
    return Object.fromEntries(
      rows.map((r) => [r.key.slice(group.length + 1), parseJson(r.content)]),
    );
  });
}

export function getPage(db, slug, locale = 'en') {
  return cached(`page:${slug}:${locale}`, async () => {
    const row = await db('cms_pages').where({ slug, locale, is_published: true }).first();
    if (!row) return null;
    return {
      slug: row.slug,
      title: row.title,
      body: parseJson(row.body, []),
      seoTitle: row.seo_title,
      seoDescription: row.seo_description,
      ogImage: row.og_image,
      updatedAt: row.updated_at,
    };
  });
}

export function getFaqs(db) {
  return cached('faqs', () =>
    db('faqs')
      .where({ is_published: true })
      .orderBy([{ column: 'sort' }, { column: 'id' }])
      .select('id', 'category', 'question', 'answer'),
  );
}

/** Open roles for /careers (list: no descriptions). */
export function getOpenings(db) {
  return cached('careers', async () =>
    (await listOpenOpenings(db)).map((r) => {
      const { description: _d, ...rest } = publicOpening(r);
      return rest;
    }),
  );
}

/** One open role, or null (unpublished, closed or unknown). */
export function getOpening(db, slug) {
  return cached(`careers:${slug}`, async () => {
    const row = await listOpenOpenings(db).where({ slug }).first();
    return row ? publicOpening(row) : null;
  });
}

/** Service landing pages (from the `services.pages` block). */
export async function getServicePages(db) {
  const group = await getBlockGroup(db, 'services');
  return Array.isArray(group.pages) ? group.pages : [];
}
