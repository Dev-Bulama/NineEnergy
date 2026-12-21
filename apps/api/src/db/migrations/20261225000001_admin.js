/**
 * Stage 7: admin panel. Ban status and reasons on users, resolution notes on transactions,
 * canned support replies.
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  await knex.raw(
    "ALTER TABLE users MODIFY status ENUM('active','suspended','banned','deleted') NOT NULL DEFAULT 'active'",
  );
  await knex.schema.alterTable('users', (t) => {
    t.string('status_reason', 255).nullable(); // why staff suspended or banned the account
    t.timestamp('status_changed_at').nullable();
  });
  await knex.schema.alterTable('transactions', (t) => {
    t.bigInteger('resolved_by').unsigned().nullable().references('users.id');
    t.timestamp('resolved_at').nullable();
    t.string('resolution_note', 500).nullable();
    t.index(['created_at']); // admin list, newest first
  });
  await knex.schema.createTable('canned_replies', (t) => {
    t.increments('id');
    t.string('title', 80).notNullable();
    t.text('body').notNullable();
    t.bigInteger('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at')
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
  });
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.dropTableIfExists('canned_replies');
  await knex.schema.alterTable('transactions', (t) => {
    t.dropForeign(['resolved_by']);
    t.dropColumn('resolved_by');
    t.dropColumn('resolved_at');
    t.dropColumn('resolution_note');
    t.dropIndex(['created_at']);
  });
  await knex.schema.alterTable('users', (t) => {
    t.dropColumn('status_reason');
    t.dropColumn('status_changed_at');
  });
  await knex('users').where({ status: 'banned' }).update({ status: 'suspended' });
  await knex.raw(
    "ALTER TABLE users MODIFY status ENUM('active','suspended','deleted') NOT NULL DEFAULT 'active'",
  );
}
