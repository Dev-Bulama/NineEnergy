/**
 * Stage 10 (coming-soon mode): gas and oil delivery isn't open yet. Customers and visitors can
 * ask to be told when it launches; Operations sees the list and can export it.
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  await knex.schema.createTable('waitlist', (t) => {
    t.increments('id');
    t.enu('product', ['gas', 'oil']).notNullable();
    t.bigInteger('user_id').unsigned().nullable().references('users.id').onDelete('CASCADE');
    t.string('email', 190).nullable(); // visitors; signed-in customers use their account's
    t.string('phone', 20).nullable();
    t.enu('platform', ['web', 'ios', 'android']).notNullable().defaultTo('web');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('notified_at').nullable();
    t.unique(['product', 'user_id']);
    t.unique(['product', 'email']);
    t.index(['product', 'created_at']);
  });
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.dropTableIfExists('waitlist');
}
