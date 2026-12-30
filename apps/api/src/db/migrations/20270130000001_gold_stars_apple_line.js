import { APPLE_NOT_SPONSOR } from '../../content/legal.js';

/**
 * Apple requires prize-draw rules to say Apple isn't a sponsor (App Store Review Guideline
 * 5.3.2). Adds that line to the published Gold Stars terms, after the opening paragraph,
 * keeping any wording staff have changed.
 */
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const LINE = { type: 'p', text: APPLE_NOT_SPONSOR };

export async function up(knex) {
  const pages = await knex('cms_pages').where({ slug: 'gold-stars-terms' }).select('id', 'body');
  for (const page of pages) {
    const body = parse(page.body);
    if (!Array.isArray(body) || body.some((b) => b?.text === APPLE_NOT_SPONSOR)) continue;
    const at = body.findIndex((b) => b?.type === 'p');
    body.splice(at < 0 ? 0 : at + 1, 0, LINE);
    await knex('cms_pages')
      .where({ id: page.id })
      .update({ body: JSON.stringify(body), updated_at: knex.fn.now() });
  }
}

export async function down(knex) {
  const pages = await knex('cms_pages').where({ slug: 'gold-stars-terms' }).select('id', 'body');
  for (const page of pages) {
    const body = parse(page.body);
    if (!Array.isArray(body)) continue;
    await knex('cms_pages')
      .where({ id: page.id })
      .update({ body: JSON.stringify(body.filter((b) => b?.text !== APPLE_NOT_SPONSOR)) });
  }
}
