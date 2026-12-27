import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { getAccess } from '../../src/auth/users.js';
import { newUser } from './helpers/client.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, lastAudit } = fixtures(db, app);
let owner;

beforeAll(async () => {
  owner = await staff(['super_admin']);
});
afterAll(async () => {
  await db.destroy();
});

const invite = (who, body) =>
  who.c.post(`${A}/admin/admins`, {
    role: 'finance',
    clearance: 2,
    title: 'Finance Officer',
    sendInvite: true,
    ...body,
  });

describe('admin management', () => {
  it('invites a brand-new person: account, role, title, clearance and an invitation', async () => {
    const u = newUser();
    const res = await invite(owner, {
      firstName: 'Ngozi',
      lastName: 'Eze',
      email: u.email.toUpperCase(),
      phone: '0803 444 5566',
      title: 'Depot Manager',
      clearance: 3,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Ngozi Eze',
      email: u.email,
      phone: '+2348034445566',
      title: 'Depot Manager',
      clearance: 3,
      status: 'invited',
      roles: [{ name: 'finance', label: 'Finance' }],
    });
    const user = await db('users').where({ email: u.email }).first();
    const access = await getAccess(db, user.id);
    expect(access.roles).toEqual(expect.arrayContaining(['customer', 'finance']));
    expect(access.permissions).toContain('wallet.read');
    expect(access.permissions).not.toContain('roles.manage');
    // The invitation is a one-time set-your-password link.
    const code = await db('verification_codes')
      .where({ user_id: user.id, purpose: 'password_reset' })
      .first();
    expect(code).toBeTruthy();
    expect(new Date(code.expires_at).getTime() - Date.now()).toBeGreaterThan(6 * 86_400_000);
    expect(await lastAudit('staff.invite', user.public_id)).toBeTruthy();

    const again = await invite(owner, { firstName: 'N', lastName: 'E', email: u.email });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_ADMIN');

    const list = await owner.c.get(`${A}/admin/admins`);
    expect(list.body.items.find((a) => a.email === u.email)).toMatchObject({ clearance: 3 });
    expect(list.body.clearance).toHaveLength(5);
  });

  it('an existing customer becomes an admin, keeping their account', async () => {
    const c = await customer({ balance: 50_000 });
    const res = await invite(owner, {
      firstName: 'Ignored',
      lastName: 'Name',
      email: c.email,
      role: 'support',
      sendInvite: false,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: `${c.firstName} ${c.lastName}`,
      roles: [{ name: 'support' }],
    });
    expect(Number((await db('wallets').where({ user_id: c.id }).first()).balance)).toBe(50_000);
    const n = await db('notifications').where({ user_id: c.id, type: 'staff_access' }).first();
    expect(n).toBeTruthy();
  });

  it('each role sees only its own features', async () => {
    const u = newUser();
    await invite(owner, { firstName: 'Sola', lastName: 'Ade', email: u.email, role: 'support' });
    const user = await db('users').where({ email: u.email }).first();
    const access = await getAccess(db, user.id);
    expect(access.permissions).toContain('support.manage');
    expect(access.permissions).not.toContain('wallet.credit.approve');
    expect(access.permissions).not.toContain('roles.manage');
  });

  it('clearance: admins only manage people below their own level', async () => {
    const lead = await staff(['admin']);
    // The Admin role doesn't manage staff by default; give it roles.manage for this test.
    await db('staff_profiles')
      .insert({ user_id: lead.id, clearance: 3 })
      .onConflict('user_id')
      .merge(['clearance']);
    const roleMgr = await db('roles').where({ name: 'admin' }).first('id');
    const perm = await db('permissions').where({ key: 'roles.manage' }).first('id');
    await db('role_permissions')
      .insert({ role_id: roleMgr.id, permission_id: perm.id })
      .onConflict(['role_id', 'permission_id'])
      .ignore();
    try {
      const high = await invite(lead, {
        firstName: 'Too',
        lastName: 'High',
        email: newUser().email,
        clearance: 3,
      });
      expect(high.status).toBe(403);
      expect(high.body.error.code).toBe('CLEARANCE');
      const superRole = await invite(lead, {
        firstName: 'Sup',
        lastName: 'Er',
        email: newUser().email,
        role: 'super_admin',
        clearance: 1,
      });
      expect(superRole.status).toBe(403);
      const ok = await invite(lead, {
        firstName: 'Low',
        lastName: 'Er',
        email: newUser().email,
        role: 'support',
        clearance: 2,
      });
      expect(ok.status).toBe(201);

      // Change title and clearance; never your own access.
      const upd = await lead.c.patch(`${A}/admin/admins/${ok.body.id}`, {
        title: 'Section Manager',
        clearance: 1,
      });
      expect(upd.body).toMatchObject({ title: 'Section Manager', clearance: 1 });
      expect(await lastAudit('staff.profile', ok.body.id)).toBeTruthy();
      const raise = await lead.c.patch(`${A}/admin/admins/${ok.body.id}`, { clearance: 4 });
      expect(raise.status).toBe(403);
      const me = await db('users').where({ id: lead.id }).first('public_id');
      expect(
        (await lead.c.patch(`${A}/admin/admins/${me.public_id}`, { title: 'x y' })).status,
      ).toBe(403);

      // Remove access: they stay a customer.
      expect((await lead.c.del(`${A}/admin/admins/${ok.body.id}`)).status).toBe(204);
      const gone = await db('users').where({ public_id: ok.body.id }).first('id');
      expect((await getAccess(db, gone.id)).isStaff).toBe(false);
      expect((await owner.c.get(`${A}/admin/admins`)).body.items.map((a) => a.id)).not.toContain(
        ok.body.id,
      );
    } finally {
      await db('role_permissions').where({ role_id: roleMgr.id, permission_id: perm.id }).del();
    }
  });

  it('exports admins as CSV and checks inputs; only roles.manage gets in', async () => {
    const csv = await owner.c.get(`${A}/admin/admins/export.csv`);
    expect(csv.status).toBe(200);
    expect(csv.text).toMatch(
      /^\uFEFF?First name,Last name,Email,Phone,Admin type,Role title,Clearance/,
    );
    expect(await lastAudit('staff.export')).toBeTruthy();

    const bad = await invite(owner, {
      firstName: '',
      lastName: 'X',
      email: 'not-an-email',
      phone: '123',
      clearance: 9,
    });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.details.fields)).toEqual(
      expect.arrayContaining(['firstName', 'email', 'phone', 'clearance']),
    );
    const support = await staff(['support']);
    expect((await support.c.get(`${A}/admin/admins`)).status).toBe(403);
    expect(
      (await invite(support, { firstName: 'A', lastName: 'B', email: newUser().email })).status,
    ).toBe(403);
  });

  it('resends an invitation until they sign in', async () => {
    const u = newUser();
    const made = await invite(owner, { firstName: 'Kola', lastName: 'Ojo', email: u.email });
    await db('verification_codes')
      .where({ purpose: 'password_reset' })
      .whereIn('user_id', db('users').where({ email: u.email }).select('id'))
      .update({ created_at: new Date(Date.now() - 5 * 60_000) });
    expect((await owner.c.post(`${A}/admin/admins/${made.body.id}/resend-invite`)).status).toBe(
      204,
    );
    await db('users').where({ email: u.email }).update({ last_login_at: new Date() });
    const done = await owner.c.post(`${A}/admin/admins/${made.body.id}/resend-invite`);
    expect(done.status).toBe(409);
  });
});
