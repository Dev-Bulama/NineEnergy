import { TOTP, Secret } from 'otpauth';
import { createUser } from '../../../src/auth/users.js';
import { setPin } from '../../../src/auth/pin.js';
import { postJournal, systemAccountId, ensureWallet } from '../../../src/wallet/ledger.js';
import { browser, newUser } from './client.js';

export const A = '/api/v1';

/** Factories bound to one db + app: customers with money, staff with 2FA on. */
export function fixtures(db, app) {
  async function fund(userId, amount) {
    await ensureWallet(db, userId);
    await db.transaction(async (trx) => {
      const w = await trx('wallets').where({ user_id: userId }).first('account_id');
      await postJournal(trx, {
        type: 'bonus',
        description: 'Test funds',
        sourceType: 'test_fund',
        sourceId: Date.now() * 1000 + Math.floor(Math.random() * 1000),
        lines: [
          { accountId: w.account_id, amount },
          { accountId: await systemAccountId(trx, 'promotions'), amount: -amount },
        ],
      });
    });
  }

  async function customer({ balance = 2_000_000, name, roles } = {}) {
    const u = newUser(name ? { firstName: name[0], lastName: name[1] } : {});
    const id = await createUser(db, {
      ...u,
      phone: '+234' + u.phone.slice(1),
      verified: true,
      roles,
    });
    await setPin(db, id, '2580');
    if (balance) await fund(id, balance);
    const c = browser(app);
    await c.post(`${A}/auth/login`, { identifier: u.email, password: u.password });
    const { public_id: publicId } = await db('users').where({ id }).first('public_id');
    return { c, id, publicId, ...u };
  }

  async function staff(roles = ['support']) {
    const s = await customer({ balance: 0, roles });
    const setup = await s.c.post(`${A}/account/2fa/totp/setup`);
    const totp = new TOTP({ secret: Secret.fromBase32(setup.body.secret) });
    await s.c.post(`${A}/account/2fa/totp/enable`, { code: totp.generate() });
    return { ...s, totp };
  }

  const buy = (c, body = {}) =>
    c.post(`${A}/purchases`, {
      pin: '2580',
      service: 'mtn',
      beneficiary: '08011111111',
      amount: 100_000,
      ...body,
    });

  const balanceOf = async (id) =>
    Number((await db('wallets').where({ user_id: id }).first()).balance);

  /** Latest audit entry for an action (and optional entity id). */
  const lastAudit = (action, entityId) => {
    const q = db('audit_logs').where({ action }).orderBy('id', 'desc');
    if (entityId != null) q.where({ entity_id: String(entityId) });
    return q.first();
  };

  return { fund, customer, staff, buy, balanceOf, lastAudit };
}
