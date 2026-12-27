/**
 * Staff accounts keep two photos: the existing one shows in the admin console, this one on the
 * customer side, so it's clear which side is active.
 */
export async function up(knex) {
  await knex.schema.alterTable('user_profiles', (t) => {
    t.string('customer_avatar_url', 255).nullable();
  });
}

export async function down(knex) {
  await knex.schema.alterTable('user_profiles', (t) => {
    t.dropColumn('customer_avatar_url');
  });
}
