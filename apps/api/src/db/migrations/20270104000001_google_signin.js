/** Google sign-in: the Google account ("sub") linked to a user. Off until an admin turns it on. */
export async function up(knex) {
  await knex.schema.alterTable('users', (t) => {
    t.string('google_sub', 64).nullable().unique();
  });
}

export async function down(knex) {
  await knex.schema.alterTable('users', (t) => {
    t.dropUnique(['google_sub']);
    t.dropColumn('google_sub');
  });
}
