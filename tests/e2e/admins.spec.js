import { test, expect } from '@playwright/test';
import { createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/** Admin management: invite an admin, edit their access, export the list, remove access. */
test('a Super Admin invites an admin, edits them and removes their access', async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const owner = await createStaff(['super_admin']);
  const email = `e2e.invite.${info.project.name}.${Date.now()}@example.com`;
  await adminSignIn(page, owner, '/admin/admins');
  await expect(page.getByRole('heading', { name: 'Admin management', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Invite new admin' }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite new admin' });
  await dialog.getByRole('button', { name: 'Invite admin' }).click();
  await expect(dialog.getByText('Required').first()).toBeVisible();
  await dialog.getByLabel('First name').fill('Amaka');
  await dialog.getByLabel('Last name').fill('Obi');
  await dialog.getByLabel('Email address').fill(email);
  await dialog.getByLabel('Admin type').selectOption('finance');
  await dialog.getByLabel('Clearance level').selectOption('3');
  await dialog.getByLabel('Role title').fill('Depot Manager');
  // A fresh number each run: phone numbers are unique across accounts.
  await dialog.getByLabel('Phone number').fill(`0907${String(Date.now()).slice(-7)}`);
  await expect(dialog.getByRole('checkbox', { name: /Send invitation email/ })).toBeChecked();
  await qualityGates(page);
  await dialog.getByRole('button', { name: 'Invite admin' }).click();
  await expect(dialog).toBeHidden();

  // The list shows as a table on wide screens and as cards on phones: check what's visible.
  await page.getByRole('searchbox', { name: 'Search admins' }).fill(email);
  const seen = (text) =>
    page.getByRole('main').getByText(text, { exact: true }).filter({ visible: true });
  const button = (name) => page.getByRole('button', { name }).filter({ visible: true });
  await expect(seen('Finance')).toBeVisible();
  await expect(seen('Depot Manager')).toBeVisible();
  await expect(seen('Invited')).toBeVisible();

  // Edit: new title and admin type.
  await button('Edit Amaka Obi').click();
  const edit = page.getByRole('dialog', { name: 'Edit Amaka Obi' });
  await edit.getByLabel('Role title').fill('General Manager');
  await edit.getByLabel('Admin type').selectOption('support');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await expect(seen('General Manager')).toBeVisible();
  await expect(seen('Support')).toBeVisible();

  // Export.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export admins' }).click();
  expect((await download).suggestedFilename()).toMatch(/admins/);

  // Remove access.
  await button('Remove admin access for Amaka Obi').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove access' }).click();
  await expect(seen('General Manager')).toHaveCount(0);
  const u = await db('users').where({ email }).first('id');
  expect(u).toBeTruthy(); // their account stays
});
