/**
 * Customer reviews: one per customer (editable), shown on the website only after a staff
 * member publishes it.
 */
export async function up(knex) {
  await knex.schema.createTable('reviews', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.bigInteger('user_id').unsigned().notNullable().unique().references('users.id');
    t.tinyint('rating').unsigned().notNullable();
    t.string('title', 120).nullable();
    t.text('body').notNullable();
    t.enu('status', ['pending', 'published', 'hidden']).notNullable().defaultTo('pending');
    t.boolean('featured').notNullable().defaultTo(false);
    t.string('reply', 1000).nullable(); // public reply from the team
    t.bigInteger('moderated_by').unsigned().nullable().references('users.id');
    t.timestamp('moderated_at').nullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    t.index(['status', 'featured', 'updated_at']);
  });

  // Add "Reviews" to the footer's Company column on existing sites (new sites get it from the
  // defaults). Skipped if an admin already links /reviews or removed that column.
  const row = await knex('cms_blocks').where({ key: 'footer.links', locale: 'en' }).first();
  if (row) {
    const content = typeof row.content === 'string' ? JSON.parse(row.content) : row.content;
    const company = content?.columns?.find((c) => c.title === 'Company');
    const linked = content?.columns?.some((c) => c.links?.some((l) => l.href === '/reviews'));
    if (company && !linked) {
      const at = company.links.findIndex((l) => l.href === '/contact');
      company.links.splice(at < 0 ? company.links.length : at, 0, {
        label: 'Reviews',
        href: '/reviews',
      });
      await knex('cms_blocks')
        .where({ key: 'footer.links', locale: 'en' })
        .update({ content: JSON.stringify(content) });
    }
  }
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('reviews');
}
