/**
 * Careers: job openings managed in Admin › Content › Careers and listed on /careers. Applicants
 * apply by email or on an external form; the app stores no applications or CVs.
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  await knex.schema.createTable('job_openings', (t) => {
    t.increments('id');
    t.string('slug', 120).notNullable().unique();
    t.string('title', 150).notNullable();
    t.string('department', 80).notNullable();
    t.string('location', 120).notNullable();
    t.enu('employment_type', ['full_time', 'part_time', 'contract', 'internship'])
      .notNullable()
      .defaultTo('full_time');
    t.string('summary', 300).notNullable();
    t.text('description').notNullable();
    t.string('apply_email', 190).nullable();
    t.string('apply_url', 500).nullable();
    t.date('closes_on').nullable();
    t.boolean('is_published').notNullable().defaultTo(false);
    t.integer('sort').notNullable().defaultTo(0);
    t.timestamp('published_at').nullable();
    t.timestamps(true, true);
    t.index(['is_published', 'sort']);
  });

  // Add "Careers" to the footer's Company column on sites that already exist (new sites get it
  // from the defaults). Skipped if an admin already links /careers or removed that column.
  const row = await knex('cms_blocks').where({ key: 'footer.links', locale: 'en' }).first();
  if (row) {
    const content = typeof row.content === 'string' ? JSON.parse(row.content) : row.content;
    const company = content?.columns?.find((c) => c.title === 'Company');
    const linked = content?.columns?.some((c) => c.links?.some((l) => l.href === '/careers'));
    if (company && !linked) {
      const at = company.links.findIndex((l) => l.href === '/contact');
      company.links.splice(at < 0 ? company.links.length : at, 0, {
        label: 'Careers',
        href: '/careers',
      });
      await knex('cms_blocks')
        .where({ key: 'footer.links', locale: 'en' })
        .update({ content: JSON.stringify(content) });
    }
  }
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.dropTableIfExists('job_openings');
}
