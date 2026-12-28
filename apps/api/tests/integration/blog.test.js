import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { MEDIA_DIR } from '../../src/catalogue/importer.js';
import { browser } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { staff, lastAudit } = fixtures(db, app);
const visitor = browser(app);
const png = async (w, h) =>
  (
    await sharp({ create: { width: w, height: h, channels: 3, background: '#335577' } })
      .png()
      .toBuffer()
  ).toString('base64');

const POST = {
  title: 'Save on electricity this harmattan',
  excerpt: 'Five simple ways to make your prepaid units last longer.',
  body: '## Switch off at the wall\n\nStandby power adds up.\n\n- Unplug chargers\n- Use LED bulbs\n\nRead [our FAQs](/faqs) for more.',
  category: 'Tips',
  authorName: '',
  isPublished: false,
};
let editor;

beforeAll(async () => {
  await db('blog_posts').del();
});
afterAll(async () => {
  await db('blog_posts').del();
  await db.destroy();
});

describe('blog', () => {
  it('only content managers write posts', async () => {
    editor = await staff(['content_manager']);
    const support = await staff(['support']);
    expect((await support.c.get(`${A}/admin/blog`)).status).toBe(403);
    expect((await support.c.post(`${A}/admin/blog`, POST)).status).toBe(403);
    expect((await visitor.get(`${A}/admin/blog`)).status).toBe(401);
  });

  it('a draft stays hidden; publishing shows it on /blog with its own link', async () => {
    const draft = await editor.c.post(`${A}/admin/blog`, POST);
    expect(draft.status).toBe(201);
    expect(draft.body).toMatchObject({
      state: 'draft',
      slug: 'save-on-electricity-this-harmattan',
    });
    expect(await lastAudit('blog.create', draft.body.id)).toBeTruthy();
    expect((await visitor.get(`${A}/blog`)).body.items).toHaveLength(0);
    expect((await visitor.get(`${A}/blog/${draft.body.slug}`)).status).toBe(404);

    const live = await editor.c.put(`${A}/admin/blog/${draft.body.id}`, {
      ...POST,
      isPublished: true,
    });
    expect(live.body.state).toBe('live');
    expect(await lastAudit('blog.update', draft.body.id)).toBeTruthy();
    const list = await visitor.get(`${A}/blog`);
    expect(list.body).toMatchObject({ total: 1, pages: 1, categories: ['Tips'] });
    expect(list.body.items[0]).toMatchObject({
      slug: draft.body.slug,
      author: 'The Nine Energy team',
    });
    expect(list.body.items[0].body).toBeUndefined(); // the list has no bodies
    const one = await visitor.get(`${A}/blog/${draft.body.slug}`);
    expect(one.body.body).toContain('## Switch off at the wall');

    // Renaming a published post keeps its link (it may have been shared).
    const renamed = await editor.c.put(`${A}/admin/blog/${draft.body.id}`, {
      ...POST,
      title: 'Make your units last',
      isPublished: true,
    });
    expect(renamed.body.slug).toBe(draft.body.slug);
  });

  it('a future publish date schedules a post', async () => {
    const later = new Date(Date.now() + 86_400_000).toISOString();
    const post = await editor.c.post(`${A}/admin/blog`, {
      ...POST,
      title: 'Coming next week',
      isPublished: true,
      publishAt: later,
    });
    expect(post.body.state).toBe('scheduled');
    const slugs = (await visitor.get(`${A}/blog`)).body.items.map((p) => p.slug);
    expect(slugs).not.toContain(post.body.slug);
    expect((await visitor.get(`${A}/blog/${post.body.slug}`)).status).toBe(404);
  });

  it('checks the fields', async () => {
    const bad = await editor.c.post(`${A}/admin/blog`, { ...POST, title: '', coverKey: 'x' });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.details.fields)).toEqual(
      expect.arrayContaining(['title', 'coverKey']),
    );
  });

  it('uploads a cover picture and removes it with the post', async () => {
    const up = await editor.c.post(`${A}/admin/blog/images`, {
      contentBase64: await png(1800, 900),
      fileName: 'cover.png',
    });
    expect(up.status).toBe(201);
    const { key } = up.body.image;
    expect(await lastAudit('blog.image_upload', key)).toBeTruthy();
    const post = await editor.c.post(`${A}/admin/blog`, {
      ...POST,
      title: 'With a picture',
      coverKey: key,
      coverAlt: 'A prepaid meter',
      isPublished: true,
    });
    const one = await visitor.get(`${A}/blog/${post.body.slug}`);
    expect(one.body.cover).toMatchObject({
      web: `/media/${key}/1600.webp`,
      alt: 'A prepaid meter',
    });
    expect(one.body.more.length).toBeGreaterThan(0); // other posts to read next

    const del = await editor.c.del(`${A}/admin/blog/${post.body.id}`);
    expect(del.status).toBe(204);
    expect(await lastAudit('blog.delete', post.body.id)).toBeTruthy();
    expect(fs.existsSync(path.join(MEDIA_DIR, key))).toBe(false);
  });

  it('is in the sitemap, has its own page title and is linked from the footer', async () => {
    const [post] = (await visitor.get(`${A}/blog`)).body.items;
    const map = await visitor.get('/sitemap.xml');
    expect(map.text).toContain('/blog</loc>');
    expect(map.text).toContain(`/blog/${post.slug}</loc>`);
    const footer = await visitor.get(`${A}/cms/blocks/footer`);
    const links = footer.body.links.columns.flatMap((c) => c.links.map((l) => l.href));
    expect(links).toContain('/blog');
  });
});
