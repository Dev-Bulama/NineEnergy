/**
 * Partner logos (the sliding strip on the app's welcome screen) and logos admins upload for
 * a service. A service shows its uploaded logo first, then the one copied from VTpass; a
 * catalogue re-import never replaces an uploaded logo.
 */
export async function up(knex) {
  await knex.schema.createTable('partners', (t) => {
    t.increments('id');
    t.string('name', 120).notNullable();
    t.string('logo_path', 255).notNullable(); // under the media folder
    t.string('url', 500).nullable();
    t.boolean('is_active').notNullable().defaultTo(true);
    t.integer('sort').notNullable().defaultTo(0);
    t.timestamps(true, true);
    t.index(['is_active', 'sort']);
  });
  await knex.schema.alterTable('services', (t) => {
    t.string('logo_path', 255).nullable();
  });
}

export async function down(knex) {
  await knex.schema.alterTable('services', (t) => t.dropColumn('logo_path'));
  await knex.schema.dropTable('partners');
}
