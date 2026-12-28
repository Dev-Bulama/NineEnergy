/**
 * Blog: posts written in Admin › Content › Blog and shown at /blog (and in the app's
 * "What's new"). A post is a draft until published; a publish date in the future schedules it.
 * Also adds "Blog" to the footer's Company column on sites that already exist.
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  await knex.schema.createTable('blog_posts', (t) => {
    t.increments('id');
    t.string('slug', 120).notNullable().unique();
    t.string('title', 150).notNullable();
    t.string('excerpt', 300).notNullable();
    t.text('body', 'mediumtext').notNullable();
    t.string('category', 60).nullable();
    t.string('cover_key', 120).nullable();
    t.string('cover_alt', 200).nullable();
    t.string('author_name', 100).nullable();
    t.boolean('is_published').notNullable().defaultTo(false);
    t.timestamp('published_at').nullable();
    t.bigInteger('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.bigInteger('updated_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamps(true, true);
    t.index(['is_published', 'published_at']);
  });

  const row = await knex('cms_blocks').where({ key: 'footer.links', locale: 'en' }).first();
  if (row) {
    const content = typeof row.content === 'string' ? JSON.parse(row.content) : row.content;
    const company = content?.columns?.find((c) => c.title === 'Company');
    const linked = content?.columns?.some((c) => c.links?.some((l) => l.href === '/blog'));
    if (company && !linked) {
      const at = company.links.findIndex((l) => l.href === '/careers');
      company.links.splice(at < 0 ? company.links.length : at, 0, { label: 'Blog', href: '/blog' });
      await knex('cms_blocks')
        .where({ key: 'footer.links', locale: 'en' })
        .update({ content: JSON.stringify(content) });
    }
  }
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.dropTableIfExists('blog_posts');
  const row = await knex('cms_blocks').where({ key: 'footer.links', locale: 'en' }).first();
  if (row) {
    const content = typeof row.content === 'string' ? JSON.parse(row.content) : row.content;
    for (const c of content?.columns || [])
      c.links = (c.links || []).filter((l) => l.href !== '/blog');
    await knex('cms_blocks')
      .where({ key: 'footer.links', locale: 'en' })
      .update({ content: JSON.stringify(content) });
  }
}
