/**
 * Stage 9: chatbot and third-party scripts pasted in by a Super Admin, and a log of what the
 * browser's security policy (CSP) blocked, so the admin can see which domains a script needs.
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  await knex.schema.createTable('site_scripts', (t) => {
    t.increments('id');
    t.uuid('public_id').notNullable().unique();
    t.string('name', 80).notNullable();
    t.enu('kind', ['chatbot', 'analytics', 'other']).notNullable();
    t.text('code', 'mediumtext').notNullable(); // the snippet exactly as pasted
    t.enu('position', ['head', 'body']).notNullable().defaultTo('body');
    t.json('surfaces').notNullable(); // { public, app, admin, mobile }
    t.json('csp_domains').notNullable(); // extra origins the script needs, e.g. wss://…
    t.boolean('enabled').notNullable().defaultTo(false);
    t.bigInteger('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.bigInteger('updated_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at')
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
  });

  // One row per (directive, blocked origin); counts repeats instead of storing every report.
  await knex.schema.createTable('csp_reports', (t) => {
    t.increments('id');
    t.string('directive', 40).notNullable();
    t.string('blocked', 200).notNullable(); // an origin, or inline / eval / data
    t.string('page', 200).notNullable(); // path only, no query string
    t.integer('count').unsigned().notNullable().defaultTo(1);
    t.timestamp('first_seen').notNullable().defaultTo(knex.fn.now());
    t.timestamp('last_seen').notNullable().defaultTo(knex.fn.now());
    t.unique(['directive', 'blocked']);
    t.index(['last_seen']);
  });

  // Scripts run with full access to the pages they load on, so only Super Admin manages them
  // (the brief, §8). Take the permission back from every other role.
  const perm = await knex('permissions').where({ key: 'scripts.manage' }).first('id');
  if (perm) {
    const superAdmin = await knex('roles').where({ name: 'super_admin' }).first('id');
    await knex('role_permissions')
      .where({ permission_id: perm.id })
      .modify((q) => superAdmin && q.whereNot({ role_id: superAdmin.id }))
      .del();
  }

  // The "Live chat" feature switch and integration are replaced by the scripts manager.
  const features = await knex('settings').where({ key: 'features' }).first('value');
  if (features) {
    const value = typeof features.value === 'string' ? JSON.parse(features.value) : features.value;
    delete value.chatbot;
    await knex('settings')
      .where({ key: 'features' })
      .update({ value: JSON.stringify(value) });
  }
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.dropTableIfExists('csp_reports');
  await knex.schema.dropTableIfExists('site_scripts');
}
