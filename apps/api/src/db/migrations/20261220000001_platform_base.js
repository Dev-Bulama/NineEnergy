/**
 * Stage 0 base tables: platform settings and the MySQL-backed job queue
 * (hPanel has no Redis). Later stages add identity, wallet, catalogue, etc.
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  await knex.schema.createTable('settings', (t) => {
    t.bigIncrements('id');
    t.string('key', 120).notNullable().unique();
    t.json('value').notNullable();
    t.boolean('is_encrypted').notNullable().defaultTo(false);
    t.boolean('is_public').notNullable().defaultTo(false);
    t.timestamps(true, true);
  });

  await knex.schema.createTable('jobs', (t) => {
    t.bigIncrements('id');
    t.string('queue', 60).notNullable().defaultTo('default');
    t.string('name', 120).notNullable();
    t.json('payload');
    t.enu('status', ['queued', 'running', 'done', 'failed']).notNullable().defaultTo('queued');
    t.integer('attempts').unsigned().notNullable().defaultTo(0);
    t.integer('max_attempts').unsigned().notNullable().defaultTo(5);
    t.datetime('run_at').notNullable().defaultTo(knex.fn.now());
    t.datetime('locked_at');
    t.string('locked_by', 120);
    t.text('last_error');
    t.timestamps(true, true);
    t.index(['status', 'run_at'], 'jobs_status_run_at_idx');
    t.index(['queue', 'status'], 'jobs_queue_status_idx');
  });
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.dropTableIfExists('jobs');
  await knex.schema.dropTableIfExists('settings');
}
