import { SYSTEM_ACCOUNTS } from '../../../wallet/ledger.js';
import { ensureWallet } from '../../../wallet/ledger.js';

/**
 * System ledger accounts, and wallets for any existing users (all environments).
 * @param {import('knex').Knex} knex
 */
export async function seed(knex) {
  for (const { code, name } of Object.values(SYSTEM_ACCOUNTS)) {
    await knex('ledger_accounts')
      .insert({ code, name, kind: 'system' })
      .onConflict('code')
      .ignore();
  }
  const missing = await knex('users')
    .leftJoin('wallets', 'wallets.user_id', 'users.id')
    .whereNull('wallets.id')
    .select('users.id');
  for (const u of missing) await ensureWallet(knex, u.id);
}
