/**
 * Sign-up verification becomes optional and starts off (owner's decision): email and phone
 * codes are required only when switched on in Admin › Settings › Security. Existing sites are
 * switched off once here; customers waiting to verify can use their accounts straight away.
 * @param {import('knex').Knex} knex
 */
export async function up(knex) {
  for (const key of ['auth.requireEmailVerification', 'auth.requirePhoneVerification']) {
    await knex('settings')
      .insert({ key, value: JSON.stringify(false), is_public: true })
      .onConflict('key')
      .merge(['value']);
  }
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex('settings').where({ key: 'auth.requireEmailVerification' }).del();
  await knex('settings')
    .where({ key: 'auth.requirePhoneVerification' })
    .update({ value: JSON.stringify(true) });
}
