/**
 * Marketers: separate accounts (role `marketer`) with a code customers sign up with, so
 * admins can see which marketer brought whom, and when.
 */
export async function up(knex) {
  await knex.schema.createTable('marketers', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.bigInteger('user_id')
      .unsigned()
      .notNullable()
      .unique()
      .references('users.id')
      .onDelete('CASCADE');
    t.string('code', 16).notNullable().unique();
    t.enu('status', ['active', 'suspended']).notNullable().defaultTo('active');
    t.string('state', 60).nullable();
    t.text('note').nullable();
    t.bigInteger('updated_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamps(true, true);
  });
  await knex.schema.alterTable('users', (t) => {
    t.bigInteger('marketer_id')
      .unsigned()
      .nullable()
      .references('marketers.id')
      .onDelete('SET NULL');
    t.index(['marketer_id', 'created_at']);
  });
}

export async function down(knex) {
  await knex.schema.alterTable('users', (t) => {
    t.dropForeign(['marketer_id']);
    t.dropIndex(['marketer_id', 'created_at']);
    t.dropColumn('marketer_id');
  });
  await knex.schema.dropTableIfExists('marketers');
}
