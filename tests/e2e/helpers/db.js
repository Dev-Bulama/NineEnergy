/**
 * Direct access to the TEST database from Playwright specs (for arranging state that the
 * admin UI will manage in later stages). Never points at a non-test database.
 */
process.env.NODE_ENV = 'test';
const { createDb } = await import('../../../apps/api/src/db/knex.js');

export const db = createDb();

export async function setHeroStyle(style) {
  const row = await db('cms_blocks').where({ key: 'landing.hero', locale: 'en' }).first();
  const content = typeof row.content === 'string' ? JSON.parse(row.content) : row.content;
  content.style = style;
  await db('cms_blocks')
    .where({ id: row.id })
    .update({ content: JSON.stringify(content) });
}

/** Create a verified user directly (e.g. staff accounts for admin tests). */
export async function createVerifiedUser({ roles = ['customer'], password = 'Passw0rd!x' } = {}) {
  const { createUser } = await import('../../../apps/api/src/auth/users.js');
  const u = randomUser();
  await createUser(db, { ...u, phone: '+234' + u.phone.slice(1), password, roles, verified: true });
  return { ...u, password };
}

let seq = 0;
export function randomUser() {
  seq += 1;
  const n =
    String(Math.floor(Math.random() * 1e6)).padStart(6, '0') + String(seq % 100).padStart(2, '0');
  return {
    firstName: 'Kemi',
    lastName: 'Tester',
    email: `e2e${n}@example.com`,
    phone: `090${n}`,
  };
}

/** A verified customer with a transaction PIN and (optionally) wallet money, in kobo. */
export async function createCustomer({ balance = 0, pin = '2580' } = {}) {
  const u = await createVerifiedUser();
  const row = await db('users').where({ email: u.email }).first('id');
  const { setPin } = await import('../../../apps/api/src/auth/pin.js');
  await setPin(db, row.id, pin);
  if (balance) await fundWallet(row.id, balance);
  return { ...u, id: row.id, pin };
}

/** Credit a wallet through a balanced bonus journal (the only way money enters a wallet). */
export async function fundWallet(userId, amount) {
  const { postJournal, systemAccountId, ensureWallet } =
    await import('../../../apps/api/src/wallet/ledger.js');
  await ensureWallet(db, userId);
  await db.transaction(async (trx) => {
    const w = await trx('wallets').where({ user_id: userId }).first('account_id');
    await postJournal(trx, {
      type: 'bonus',
      description: 'E2E funds',
      sourceType: 'e2e_fund',
      sourceId: Date.now() * 1000 + Math.floor(Math.random() * 1000),
      lines: [
        { accountId: w.account_id, amount },
        { accountId: await systemAccountId(trx, 'promotions'), amount: -amount },
      ],
    });
  });
}

/** A staff account with authenticator 2FA already on. Returns the base32 secret. */
export async function createStaff(roles = ['admin']) {
  const u = await createVerifiedUser({ roles });
  const { Secret } = await import('otpauth');
  const { encrypt } = await import('../../../apps/api/src/lib/crypto.js');
  const secret = new Secret({ size: 20 }).base32;
  await db('users')
    .where({ email: u.email })
    .update({ two_factor_method: 'totp', totp_secret_enc: encrypt(secret) });
  return { ...u, secret };
}
