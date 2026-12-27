/** The footer's Gift shop link now opens the public gift shop (anyone can browse it). */
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

async function point(knex, from, to) {
  const footer = await knex('cms_blocks').where({ key: 'footer.links', locale: 'en' }).first();
  const content = footer && parse(footer.content);
  if (!content?.columns) return;
  let changed = false;
  for (const col of content.columns)
    for (const l of col.links || [])
      if (l.href === from) {
        l.href = to;
        changed = true;
      }
  if (changed)
    await knex('cms_blocks')
      .where({ id: footer.id })
      .update({ content: JSON.stringify(content) });
}

export const up = (knex) => point(knex, '/app/gift-shop', '/gift-shop');
export const down = (knex) => point(knex, '/gift-shop', '/app/gift-shop');
