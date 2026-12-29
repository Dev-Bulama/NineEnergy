import { DEFAULT_PAGES } from '../../content/defaults.js';

/**
 * Gold Stars is approved: publish its terms page (linked from the footer) and switch the
 * promotion on, keeping any minimum, terms link or permit number staff already saved.
 * Staff can switch it off again in Admin › Settings.
 */
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const LINK = { label: 'Gold Stars terms', href: '/gold-stars-terms' };

export async function up(knex) {
  const page = DEFAULT_PAGES.find((p) => p.slug === 'gold-stars-terms');
  if (!(await knex('cms_pages').where({ slug: page.slug, locale: 'en' }).first('id')))
    await knex('cms_pages').insert({ ...page, locale: 'en', body: JSON.stringify(page.body) });

  const footer = await knex('cms_blocks').where({ key: 'footer.links', locale: 'en' }).first();
  if (footer) {
    const content = parse(footer.content);
    const legal = content?.columns?.find((c) => c.title === 'Legal');
    if (legal && !legal.links.some((l) => l.href === LINK.href)) {
      const at = legal.links.findIndex((l) => l.href === '/delete-account');
      legal.links.splice(at < 0 ? legal.links.length : at, 0, LINK);
      await knex('cms_blocks')
        .where({ id: footer.id })
        .update({ content: JSON.stringify(content) });
    }
  }

  const row = await knex('settings').where({ key: 'goldStars' }).first('value');
  const was = row ? parse(row.value) : {};
  const value = JSON.stringify({
    minFunding: 100_000,
    permitNumber: '',
    ...was,
    termsUrl: was.termsUrl || LINK.href,
    enabled: true,
  });
  if (row) await knex('settings').where({ key: 'goldStars' }).update({ value });
  else await knex('settings').insert({ key: 'goldStars', value, is_public: false });
}

export async function down(knex) {
  const row = await knex('settings').where({ key: 'goldStars' }).first('value');
  if (row)
    await knex('settings')
      .where({ key: 'goldStars' })
      .update({ value: JSON.stringify({ ...parse(row.value), enabled: false }) });
  await knex('cms_pages').where({ slug: 'gold-stars-terms', locale: 'en' }).del();
  const footer = await knex('cms_blocks').where({ key: 'footer.links', locale: 'en' }).first();
  if (!footer) return;
  const content = parse(footer.content);
  const legal = content?.columns?.find((c) => c.title === 'Legal');
  if (!legal) return;
  legal.links = legal.links.filter((l) => l.href !== LINK.href);
  await knex('cms_blocks')
    .where({ id: footer.id })
    .update({ content: JSON.stringify(content) });
}
