import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createDb } from '../../src/db/knex.js';
import { mysqlConnection } from '../../src/config/db.js';
import { setupDatabase } from '../../src/db/setup.js';

/** Every app start runs setupDatabase: an empty database is built, a current one is untouched. */
const NAME = 'nine_autosetup_check';
let admin;
let db;
beforeAll(async () => {
  admin = createDb({ connection: mysqlConnection({ database: null }) });
  await admin.raw(`DROP DATABASE IF EXISTS \`${NAME}\``);
  await admin.raw(`CREATE DATABASE \`${NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  db = createDb({ connection: mysqlConnection({ database: NAME }) });
});
afterAll(async () => {
  await db.destroy();
  await admin.raw(`DROP DATABASE IF EXISTS \`${NAME}\``);
  await admin.destroy();
});

describe('automatic database setup on start', () => {
  it('builds an empty database: all migrations, base rows, no demo data', async () => {
    const r = await setupDatabase(db);
    expect(r.migrations.length).toBeGreaterThan(10);
    expect(r.seeds).toBe(5);
    expect(Number((await db('roles').count('* as n'))[0].n)).toBeGreaterThan(0);
    expect(Number((await db('settings').count('* as n'))[0].n)).toBeGreaterThan(0);
    const demo = await db('users').where('email', 'like', '%@example.com').count('* as n');
    expect(Number(demo[0].n)).toBe(0);
  });

  it('is a no-op on the next start and keeps data an admin changed', async () => {
    const before = await db('settings').first('key', 'value');
    await db('settings')
      .where({ key: before.key })
      .update({ value: JSON.stringify('changed-by-admin') });
    const users = Number((await db('users').count('* as n'))[0].n);
    const r = await setupDatabase(db);
    expect(r.migrations).toEqual([]);
    expect((await db('settings').where({ key: before.key }).first()).value).toBe(
      JSON.stringify('changed-by-admin'),
    );
    expect(Number((await db('users').count('* as n'))[0].n)).toBe(users);
  });
});
