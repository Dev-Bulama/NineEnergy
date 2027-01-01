/**
 * Customers waiting for an email that couldn't be sent (no working SMTP yet): verification,
 * "welcome back" and password-reset emails. No code is kept here: when email works again each
 * one gets a fresh code (src/auth/emailResends.js).
 *
 * Backfill: customers who asked for a verification or welcome-back code in the last 30 days
 * and still haven't used one. Codes sent before this change may never have arrived.
 */
export async function up(knex) {
  await knex.schema.createTable('email_resends', (t) => {
    t.bigIncrements('id');
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    t.enu('purpose', ['verify_email', 'claim_account', 'password_reset']).notNullable();
    t.integer('attempts').notNullable().defaultTo(0);
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.unique(['user_id', 'purpose']);
  });
  const since = new Date(Date.now() - 30 * 86_400_000);
  const waiting = await knex('verification_codes as c')
    .join('users as u', 'u.id', 'c.user_id')
    .where('c.channel', 'email')
    .where('c.created_at', '>=', since)
    .where('u.status', 'active')
    .where((q) =>
      q
        .where((v) => v.where('c.purpose', 'verify_email').whereNull('u.email_verified_at'))
        .orWhere((v) => v.where('c.purpose', 'claim_account').where('u.claim_required', true)),
    )
    .groupBy('c.user_id', 'c.purpose')
    .select('c.user_id', 'c.purpose', knex.raw('MIN(c.created_at) as created_at'));
  if (waiting.length)
    await knex('email_resends')
      .insert(
        waiting.map((w) => ({ user_id: w.user_id, purpose: w.purpose, created_at: w.created_at })),
      )
      .onConflict(['user_id', 'purpose'])
      .ignore();
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('email_resends');
}
