/**
 * Admin management: each staff member's job title ("Role title", e.g. Depot Manager) and
 * clearance level (1 lowest, 5 highest). What they can do still comes from their roles; the
 * clearance level decides who may manage whom: someone without Super Admin can only invite
 * or change admins below their own level.
 */
export async function up(knex) {
  await knex.schema.createTable('staff_profiles', (t) => {
    t.bigInteger('user_id').unsigned().primary().references('users.id').onDelete('CASCADE');
    t.string('job_title', 100).nullable();
    t.tinyint('clearance', 1).unsigned().notNullable().defaultTo(1);
    t.bigInteger('invited_by').unsigned().nullable().references('users.id').onDelete('SET NULL');
    t.timestamp('invited_at').nullable();
    t.timestamps(true, true);
  });
  // Staff who exist already: Super Admins get the top level, everyone else level 2.
  const staff = await knex('user_roles as ur')
    .join('roles as r', 'r.id', 'ur.role_id')
    .where('r.is_staff', true)
    .select('ur.user_id', 'r.name');
  const level = new Map();
  for (const s of staff)
    level.set(s.user_id, Math.max(level.get(s.user_id) || 0, s.name === 'super_admin' ? 5 : 2));
  if (level.size)
    await knex('staff_profiles').insert(
      [...level].map(([userId, clearance]) => ({ user_id: userId, clearance })),
    );
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('staff_profiles');
}
