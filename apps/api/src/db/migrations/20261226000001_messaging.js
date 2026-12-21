/**
 * Stage 7d: admin broadcasts and a delivery log for every email and SMS.
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  await knex.schema.createTable('broadcasts', (t) => {
    t.increments('id');
    t.string('title', 150).notNullable();
    t.string('body', 500).notNullable();
    t.string('link', 255).nullable();
    // offer: marketing, follows each user's "Offers and news" preferences.
    // service: service notice (outage, policy change), sent to everyone in the segment.
    t.enu('kind', ['offer', 'service']).notNullable().defaultTo('offer');
    t.json('segment').notNullable();
    t.json('channels').notNullable(); // { email, sms }; in-app is always on
    t.enu('status', ['draft', 'scheduled', 'sending', 'sent', 'cancelled'])
      .notNullable()
      .defaultTo('draft');
    t.timestamp('scheduled_at').nullable();
    t.timestamp('started_at').nullable();
    t.timestamp('sent_at').nullable();
    t.bigInteger('cursor_user_id').unsigned().notNullable().defaultTo(0); // resume point
    t.integer('recipients').unsigned().notNullable().defaultTo(0);
    t.bigInteger('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at')
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    t.index(['status', 'scheduled_at']);
  });
  await knex.schema.createTable('message_log', (t) => {
    t.bigIncrements('id');
    t.enu('channel', ['email', 'sms']).notNullable();
    t.string('recipient', 80).notNullable(); // masked: ad***@mail.com, +234*******123
    t.string('template', 40).notNullable();
    t.enu('status', ['sent', 'failed', 'captured', 'logged']).notNullable();
    t.string('error', 255).nullable();
    t.integer('broadcast_id')
      .unsigned()
      .nullable()
      .references('broadcasts.id')
      .onDelete('SET NULL');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['created_at']);
    t.index(['broadcast_id']);
  });
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.dropTableIfExists('message_log');
  await knex.schema.dropTableIfExists('broadcasts');
}
