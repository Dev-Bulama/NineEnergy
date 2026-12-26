import { PRIVACY_BODY } from '../../content/privacy.js';

/**
 * Content for sites already running: the full Privacy Policy replaces the DRAFT placeholder
 * (only if nobody edited it), and the footer's Company column gains "Marketers".
 */
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const PLACEHOLDER = 'This policy will describe what personal data we collect';

export async function up(knex) {
  const page = await knex('cms_pages').where({ slug: 'privacy', locale: 'en' }).first('id', 'body');
  if (page && JSON.stringify(parse(page.body)).includes(PLACEHOLDER)) {
    await knex('cms_pages')
      .where({ id: page.id })
      .update({ body: JSON.stringify(PRIVACY_BODY), updated_at: knex.fn.now() });
  }
  const footer = await knex('cms_blocks').where({ key: 'footer.links', locale: 'en' }).first();
  if (footer) {
    const content = parse(footer.content);
    const company = content?.columns?.find((c) => c.title === 'Company');
    if (company && !company.links.some((l) => l.href === '/marketers')) {
      const at = company.links.findIndex((l) => l.href === '/careers');
      company.links.splice(at < 0 ? company.links.length : at + 1, 0, {
        label: 'Marketers',
        href: '/marketers',
      });
      await knex('cms_blocks')
        .where({ id: footer.id })
        .update({ content: JSON.stringify(content) });
    }
  }
}

export async function down(knex) {
  const footer = await knex('cms_blocks').where({ key: 'footer.links', locale: 'en' }).first();
  if (!footer) return;
  const content = parse(footer.content);
  const company = content?.columns?.find((c) => c.title === 'Company');
  if (!company) return;
  company.links = company.links.filter((l) => l.href !== '/marketers');
  await knex('cms_blocks')
    .where({ id: footer.id })
    .update({ content: JSON.stringify(content) });
}
