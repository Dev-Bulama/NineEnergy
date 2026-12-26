/**
 * Exam PINs: "Education" reads as "Exam PINs" (WAEC, JAMB), and NECO PINs can be asked for
 * on the waitlist until a provider sells them (VTpass does not).
 */
export async function up(knex) {
  await knex.raw("ALTER TABLE waitlist MODIFY product ENUM('gas','oil','neco') NOT NULL");
  // Only rename what nobody changed in Admin.
  await knex('service_categories')
    .where({ slug: 'education', name: 'Education' })
    .update({ name: 'Exam PINs' });
  for (const [code, from, to] of [
    ['waec', 'WAEC Result Checker', 'WAEC Result Checker PIN'],
    ['jamb', 'JAMB', 'JAMB PIN'],
  ])
    await knex('services').where({ code, short_name: from }).update({ short_name: to });
}

export async function down(knex) {
  await knex('waitlist').where({ product: 'neco' }).del();
  await knex.raw("ALTER TABLE waitlist MODIFY product ENUM('gas','oil') NOT NULL");
  await knex('service_categories')
    .where({ slug: 'education', name: 'Exam PINs' })
    .update({ name: 'Education' });
  for (const [code, from, to] of [
    ['waec', 'WAEC Result Checker', 'WAEC Result Checker PIN'],
    ['jamb', 'JAMB', 'JAMB PIN'],
  ])
    await knex('services').where({ code, short_name: to }).update({ short_name: from });
}
