import { DEFAULT_PAGES } from '../../content/defaults.js';

/**
 * Sites already running get the public "Delete your account" page (Google Play asks for one)
 * and a link to it in the footer's Legal column.
 */
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const LINK = { label: 'Delete your account', href: '/delete-account' };

const legalColumn = async (knex) => {
  const footer = await knex('cms_blocks').where({ key: 'footer.links', locale: 'en' }).first();
  if (!footer) return {};
  const content = parse(footer.content);
  return { footer, content, legal: content?.columns?.find((c) => c.title === 'Legal') };
};

export async function up(knex) {
  const page = DEFAULT_PAGES.find((p) => p.slug === 'delete-account');
  const exists = await knex('cms_pages').where({ slug: page.slug, locale: 'en' }).first('id');
  if (!exists)
    await knex('cms_pages').insert({ ...page, locale: 'en', body: JSON.stringify(page.body) });

  const { footer, content, legal } = await legalColumn(knex);
  if (legal && !legal.links.some((l) => l.href === LINK.href)) {
    legal.links.push(LINK);
    await knex('cms_blocks')
      .where({ id: footer.id })
      .update({ content: JSON.stringify(content) });
  }
}

export async function down(knex) {
  await knex('cms_pages').where({ slug: 'delete-account', locale: 'en' }).del();
  const { footer, content, legal } = await legalColumn(knex);
  if (!legal) return;
  legal.links = legal.links.filter((l) => l.href !== LINK.href);
  await knex('cms_blocks')
    .where({ id: footer.id })
    .update({ content: JSON.stringify(content) });
}
