/**
 * Customers brought over from the old app (Admin › Users › Import).
 *
 * An imported account has `claim_required` set: nobody knows its password (a random one is
 * stored), so signing in or signing up with its email or phone leads to "Welcome back":
 * a code to the email proves it's theirs, then they choose a password (and add a phone
 * number if the old one wasn't a valid Nigerian mobile). Until then `phone` can be empty.
 */
const PURPOSES = [
  'verify_email',
  'verify_phone',
  'login_2fa',
  'mfa_setup',
  'pin_reset',
  'password_reset',
];

export async function up(knex) {
  await knex.schema.createTable('user_import_runs', (t) => {
    t.increments('id');
    t.bigInteger('created_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.string('filename', 200).notNullable();
    t.enu('status', ['preview', 'importing', 'imported', 'discarded'])
      .notNullable()
      .defaultTo('preview');
    t.text('rows', 'mediumtext').notNullable(); // JSON: normalised rows with their outcome
    t.text('summary').notNullable(); // JSON counts
    t.integer('created_count').notNullable().defaultTo(0);
    t.timestamp('imported_at').nullable();
    t.timestamps(true, true);
  });
  await knex.schema.alterTable('users', (t) => {
    t.string('phone', 20).nullable().alter();
    t.boolean('claim_required').notNullable().defaultTo(false);
    t.integer('import_run_id').unsigned().nullable().references('user_import_runs.id');
    t.timestamp('claimed_at').nullable();
    t.text('legacy').nullable(); // JSON: what the old app's export said (orders, status, balance)
    t.index(['claim_required']);
  });
  await knex.schema.alterTable('verification_codes', (t) => {
    t.enu('purpose', [...PURPOSES, 'claim_account'])
      .notNullable()
      .alter();
  });
}

export async function down(knex) {
  // Imported accounts that never confirmed may have no phone; NOT NULL needs a value, and a
  // rollback must not delete customers. A placeholder that is never a real number:
  await knex('users')
    .whereNull('phone')
    .update({ phone: knex.raw("CONCAT('none-', id)") });
  await knex('verification_codes').where({ purpose: 'claim_account' }).del();
  await knex.schema.alterTable('verification_codes', (t) => {
    t.enu('purpose', PURPOSES).notNullable().alter();
  });
  await knex.schema.alterTable('users', (t) => {
    t.dropForeign(['import_run_id']);
    t.dropIndex(['claim_required']);
    t.dropColumn('claim_required');
    t.dropColumn('import_run_id');
    t.dropColumn('claimed_at');
    t.dropColumn('legacy');
  });
  await knex.schema.alterTable('users', (t) => {
    t.string('phone', 20).notNullable().alter();
  });
  await knex.schema.dropTable('user_import_runs');
}
