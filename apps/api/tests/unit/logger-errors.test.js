import { describe, it, expect } from 'vitest';
import { serializeErr } from '../../src/lib/logger.js';

describe('error serializer', () => {
  it('drops SQL and bound values from knex/mysql2 errors but keeps the codes', () => {
    const err = Object.assign(
      new Error(
        "insert into `users` (`email`, `password_hash`) values ('amina@example.com', '$argon2id$v=19$secret') - Duplicate entry 'amina@example.com' for key 'users_email_unique'",
      ),
      {
        code: 'ER_DUP_ENTRY',
        errno: 1062,
        sqlState: '23000',
        sql: "insert into `users` values ('amina@example.com', '$argon2id$v=19$secret')",
        sqlMessage: "Duplicate entry 'amina@example.com' for key 'users_email_unique'",
      },
    );
    const out = serializeErr(err);
    const text = JSON.stringify(out);
    expect(text).not.toContain('amina@example.com');
    expect(text).not.toContain('argon2id');
    expect(out).not.toHaveProperty('sql');
    expect(out).toMatchObject({ code: 'ER_DUP_ENTRY', errno: 1062, sqlState: '23000' });
    expect(out.message).toBe("Duplicate entry '…' for key '…'");
  });

  it('keeps network error details readable', () => {
    const err = Object.assign(new Error('read ECONNRESET'), {
      code: 'ECONNRESET',
      errno: -104,
      syscall: 'read',
    });
    expect(serializeErr(err)).toMatchObject({
      type: 'Error',
      message: 'read ECONNRESET',
      code: 'ECONNRESET',
      syscall: 'read',
    });
  });
});
