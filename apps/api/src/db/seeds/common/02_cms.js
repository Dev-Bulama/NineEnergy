import { DEFAULT_BLOCKS, DEFAULT_PAGES, DEFAULT_FAQS } from '../../../content/defaults.js';

/**
 * Default public-site content. Insert-if-missing so admin edits survive re-seeding.
 * @param {import('knex').Knex} knex
 */
export async function seed(knex) {
  for (const [key, content] of Object.entries(DEFAULT_BLOCKS)) {
    await knex('cms_blocks')
      .insert({ key, locale: 'en', content: JSON.stringify(content) })
      .onConflict(['key', 'locale'])
      .ignore();
  }
  for (const p of DEFAULT_PAGES) {
    await knex('cms_pages')
      .insert({ ...p, locale: 'en', body: JSON.stringify(p.body) })
      .onConflict(['slug', 'locale'])
      .ignore();
  }
  const [{ n }] = await knex('faqs').count({ n: '*' });
  if (Number(n) === 0) {
    await knex('faqs').insert(DEFAULT_FAQS.map((f, i) => ({ ...f, sort: (i + 1) * 10 })));
  }
}
