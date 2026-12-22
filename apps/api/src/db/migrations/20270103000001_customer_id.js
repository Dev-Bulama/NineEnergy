import crypto from 'node:crypto';

/**
 * A short customer ID people can read out to support (e.g. NE48213907), unique per account.
 * Existing accounts get one here; new ones get one in createUser.
 */
const newId = () => `NE${crypto.randomInt(10_000_000, 100_000_000)}`;

export async function up(knex) {
  await knex.schema.alterTable('users', (t) => {
    t.string('customer_id', 16).nullable().unique();
  });
  const taken = new Set();
  const users = await knex('users').whereNull('customer_id').select('id');
  for (const { id } of users) {
    let cid;
    do cid = newId();
    while (taken.has(cid));
    taken.add(cid);
    await knex('users').where({ id }).update({ customer_id: cid });
  }
  await knex.schema.alterTable('users', (t) => {
    t.string('customer_id', 16).notNullable().alter();
  });
}

export async function down(knex) {
  await knex.schema.alterTable('users', (t) => {
    t.dropUnique(['customer_id']);
    t.dropColumn('customer_id');
  });
}
