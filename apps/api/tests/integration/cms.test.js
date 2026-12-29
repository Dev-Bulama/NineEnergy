import { describe, it, expect, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { DEFAULT_BLOCKS, DEFAULT_PAGES } from '../../src/content/defaults.js';
import { browser } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { staff, lastAudit } = fixtures(db, app);
const visitor = browser(app);

afterAll(async () => {
  // Leave the shipped content in place for other test files.
  for (const [key, content] of Object.entries(DEFAULT_BLOCKS))
    await db('cms_blocks')
      .where({ key, locale: 'en' })
      .update({ content: JSON.stringify(content) });
  for (const p of DEFAULT_PAGES)
    await db('cms_pages')
      .where({ slug: p.slug, locale: 'en' })
      .update({
        title: p.title,
        seo_title: p.seo_title,
        seo_description: p.seo_description,
        body: JSON.stringify(p.body),
        is_published: true,
      });
  await db.destroy();
});

let editor;
const fieldsOf = (res) => res.body.error?.details?.fields || {};

describe('site text (CMS)', () => {
  it('lists every block and page for content managers only', async () => {
    editor = await staff(['content_manager']);
    const res = await editor.c.get(`${A}/admin/cms`);
    expect(res.status).toBe(200);
    expect(res.body.blocks.map((b) => b.key)).toEqual(Object.keys(DEFAULT_BLOCKS));
    // Keys come back in the default's order (MySQL JSON re-sorts them), so the form reads well.
    const hero = res.body.blocks.find((b) => b.key === 'landing.hero').content;
    expect(Object.keys(hero)).toEqual(Object.keys(DEFAULT_BLOCKS['landing.hero']));
    expect(res.body.pages.find((p) => p.slug === 'terms')).toMatchObject({
      hasDraftNotice: false,
      isPublished: true,
    });
    expect(res.body.templates['landing.testimonials.items']).toEqual({
      name: '',
      location: '',
      quote: '',
    });
    const support = await staff(['support']);
    expect((await support.c.get(`${A}/admin/cms`)).status).toBe(403);
  });

  it('saves a block that keeps its shape, and shows it on the site straight away', async () => {
    const hero = structuredClone(DEFAULT_BLOCKS['landing.hero']);
    hero.subtitle = 'Pay every bill in one place.';
    hero.badges = ['Fast', 'Secure'];
    const res = await editor.c.put(`${A}/admin/cms/blocks/landing.hero`, { content: hero });
    expect(res.status).toBe(200);
    expect((await visitor.get(`${A}/cms/blocks/landing`)).body.hero.subtitle).toBe(
      'Pay every bill in one place.',
    );
    const log = await lastAudit('cms.block.update', 'landing.hero');
    expect(JSON.parse(log.before).content.subtitle).toBe(DEFAULT_BLOCKS['landing.hero'].subtitle);

    // Testimonials ship empty; new items follow the template.
    const t = await editor.c.put(`${A}/admin/cms/blocks/landing.testimonials`, {
      content: {
        title: 'What our customers say',
        items: [{ name: 'Amaka', location: 'Enugu', quote: 'Tokens in seconds.' }],
      },
    });
    expect(t.status).toBe(200);
    expect((await visitor.get(`${A}/cms/blocks/landing`)).body.testimonials.items).toHaveLength(1);

    // The last landing service has an extra href; that's allowed, unknown keys are not.
    const services = structuredClone(DEFAULT_BLOCKS['landing.services']);
    services[0].href = '/services/electricity';
    expect(
      (await editor.c.put(`${A}/admin/cms/blocks/landing.services`, { content: services })).status,
    ).toBe(200);
  });

  it('rejects edits that would break the page', async () => {
    const put = (key, content) => editor.c.put(`${A}/admin/cms/blocks/${key}`, { content });
    const hero = () => structuredClone(DEFAULT_BLOCKS['landing.hero']);

    let h = hero();
    delete h.subtitle;
    expect(fieldsOf(await put('landing.hero', h))).toHaveProperty('landing.hero.subtitle');
    h = { ...hero(), script: '<script>' };
    expect(fieldsOf(await put('landing.hero', h))).toHaveProperty('landing.hero.script');
    h = hero();
    h.primaryCta.href = 'javascript:alert(1)';
    expect(fieldsOf(await put('landing.hero', h))).toHaveProperty('landing.hero.primaryCta.href');
    h = hero();
    h.images.A.src = 'https://evil.example/x.png';
    expect(fieldsOf(await put('landing.hero', h))).toHaveProperty('landing.hero.images.A.src');
    h = hero();
    h.style = 'C';
    expect(fieldsOf(await put('landing.hero', h))).toHaveProperty('landing.hero.style');
    h = hero();
    h.badges = [1];
    expect(fieldsOf(await put('landing.hero', h))).toHaveProperty('landing.hero.badges.0');
    expect(
      fieldsOf(
        await put('landing.testimonials', { title: 'x', items: [{ name: 'A', quote: 'B' }] }),
      ),
    ).toHaveProperty('landing.testimonials.items.0.location');
    expect((await put('landing.nope', {})).status).toBe(404);
  });

  it('resets a block to the shipped default', async () => {
    const res = await editor.c.post(`${A}/admin/cms/blocks/landing.hero/reset`);
    expect(res.body.content).toEqual(DEFAULT_BLOCKS['landing.hero']);
    expect(await lastAudit('cms.block.reset', 'landing.hero')).toBeTruthy();
  });

  it('edits pages as structured blocks, and keeps legal pages published', async () => {
    const page = (await editor.c.get(`${A}/admin/cms/pages/terms`)).body;
    expect(page.body.some((b) => b.type === 'notice')).toBe(false);
    const body = [
      { type: 'h2', text: 'Using the service' },
      { type: 'p', text: 'You must be 18 or older.' },
      { type: 'ul', items: ['Keep your PIN secret', 'Check details before you pay'] },
    ];
    const res = await editor.c.put(`${A}/admin/cms/pages/terms`, {
      title: 'Terms of Service',
      seoTitle: 'Terms | The Nine Energy',
      seoDescription: 'The rules.',
      body,
      isPublished: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.hasDraftNotice).toBe(false);
    expect((await visitor.get(`${A}/cms/pages/terms`)).body.body).toEqual(body);
    expect(await lastAudit('cms.page.update', 'terms')).toBeTruthy();

    const hide = await editor.c.put(`${A}/admin/cms/pages/terms`, {
      title: 'Terms of Service',
      body,
      isPublished: false,
    });
    expect(fieldsOf(hide)).toHaveProperty('isPublished');
    const html = await editor.c.put(`${A}/admin/cms/pages/about`, {
      title: 'About',
      body: [{ type: 'html', text: '<b>x</b>' }],
      isPublished: true,
    });
    expect(html.status).toBe(422);
    const about = await editor.c.put(`${A}/admin/cms/pages/about`, {
      title: 'About us',
      body: [{ type: 'p', text: 'Hello.' }],
      isPublished: false,
    });
    expect(about.status).toBe(200);
    expect((await visitor.get(`${A}/cms/pages/about`)).status).toBe(404);
    expect((await editor.c.get(`${A}/admin/cms/pages/nope`)).status).toBe(404);
  });

  it('adds, edits, reorders and deletes FAQs', async () => {
    const created = await editor.c.post(`${A}/admin/faqs`, {
      category: 'Wallet',
      question: 'Can I withdraw my balance?',
      answer: 'Not yet. Your balance is for purchases.',
    });
    expect(created.status).toBe(201);
    const id = created.body.id;
    expect(await lastAudit('faq.create', id)).toBeTruthy();
    expect((await visitor.get(`${A}/faqs`)).body.map((f) => Number(f.id))).toContain(id);

    const hidden = await editor.c.put(`${A}/admin/faqs/${id}`, {
      category: 'Wallet',
      question: 'Can I withdraw my balance?',
      answer: 'Not yet.',
      isPublished: false,
    });
    expect(hidden.body.isPublished).toBe(false);
    expect((await visitor.get(`${A}/faqs`)).body.map((f) => Number(f.id))).not.toContain(id);

    const all = (await editor.c.get(`${A}/admin/faqs`)).body.items.map((f) => f.id);
    const order = [id, ...all.filter((x) => x !== id)];
    const re = await editor.c.post(`${A}/admin/faqs/order`, { ids: order });
    expect(re.status, JSON.stringify(re.body)).toBe(200);
    expect(re.body.items[0].id).toBe(id);
    expect((await editor.c.post(`${A}/admin/faqs/order`, { ids: [id] })).status).toBe(422);
    expect(await lastAudit('faq.reorder')).toBeTruthy();

    expect((await editor.c.del(`${A}/admin/faqs/${id}`)).status).toBe(204);
    expect(await lastAudit('faq.delete', id)).toBeTruthy();
    expect((await editor.c.put(`${A}/admin/faqs/${id}`, hidden.body)).status).toBe(404);
  });
});
