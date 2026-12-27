/**
 * Passkeys: sign in on the website with a fingerprint, face or device PIN (WebAuthn).
 * Only the public key is stored; the private key never leaves the customer's device.
 */
export async function up(knex) {
  await knex.schema.createTable('passkeys', (t) => {
    t.bigIncrements('id');
    t.uuid('public_id').notNullable().unique();
    t.bigInteger('user_id').unsigned().notNullable().references('users.id').onDelete('CASCADE');
    // base64url credential id (up to 1023 bytes raw in the spec; real ones are far shorter).
    t.string('credential_id', 700).notNullable().unique();
    t.text('public_key').notNullable(); // base64url COSE key
    t.bigInteger('counter').unsigned().notNullable().defaultTo(0);
    t.string('transports', 200).nullable();
    t.string('name', 80).notNullable();
    t.boolean('backed_up').notNullable().defaultTo(false);
    t.timestamp('last_used_at').nullable();
    t.timestamps(true, true);
    t.index(['user_id']);
  });
  // One-use challenges, kept for five minutes.
  await knex.schema.createTable('webauthn_challenges', (t) => {
    t.bigIncrements('id');
    t.string('challenge', 128).notNullable().unique();
    t.enu('purpose', ['register', 'login']).notNullable();
    t.bigInteger('user_id').unsigned().nullable().references('users.id').onDelete('CASCADE');
    t.timestamp('expires_at').notNullable();
    t.index(['expires_at']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('webauthn_challenges');
  await knex.schema.dropTableIfExists('passkeys');
}
