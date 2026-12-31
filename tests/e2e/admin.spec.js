import { test, expect } from '@playwright/test';
import { createStaff, createCustomer, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/** Every admin screen a Super Admin can open: heading, no sideways scroll, no serious axe issues. */
const PAGES = [
  ['/admin', /^Welcome back/],
  ['/admin/users', 'Users'],
  ['/admin/users/deletions', 'Users'],
  ['/admin/transactions', 'Transactions'],
  ['/admin/transactions/refunds', 'Transactions'],
  ['/admin/wallet', 'Wallets'],
  ['/admin/vtpass', 'VTpass'],
  ['/admin/reports', 'Reports'],
  ['/admin/promotions', 'Promotions'],
  ['/admin/gas-oil', 'Gas & oil'],
  ['/admin/support', 'Support'],
  ['/admin/notifications', 'Notifications'],
  ['/admin/settings', 'Settings'],
  ['/admin/settings/integrations', 'Settings'],
  ['/admin/admins', 'Admin management'],
  ['/admin/admins?tab=roles', 'Admin management'],
  ['/admin/settings/scripts', 'Settings'],
  ['/admin/system', 'Audit & system'],
  ['/admin/system?tab=health', 'Audit & system'],
];

// Each viewport project edits its own provider and setting, since projects run in parallel.
const PICK = {
  desktop: {
    naira: '450000',
    region: 'Termii (SMS)',
    provider: 'termii',
    secret: 'API key',
    setting: 'purchases.limits',
  },
  tablet: {
    naira: '440000',
    region: 'Flutterwave',
    provider: 'flutterwave',
    secret: 'Secret key',
    setting: 'purchases.limits',
  },
  mobile: {
    naira: '430000',
    region: 'Captcha (Cloudflare Turnstile)',
    provider: 'captcha',
    secret: 'Secret key',
    setting: 'purchases.limits',
  },
};

const publicId = async (email) => (await db('users').where({ email }).first('public_id')).public_id;

test.describe('admin', () => {
  test('every admin page loads and passes the quality gates', async ({ page }) => {
    test.setTimeout(180_000);
    const staff = await createStaff(['super_admin']);
    await adminSignIn(page, staff);
    for (const [path, heading] of PAGES) {
      await page.goto(path);
      await expect(page.locator('main h1').first()).toHaveText(heading);
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
      await qualityGates(page);
    }
  });

  test('staff actions are recorded in the audit log', async ({ page }, info) => {
    test.setTimeout(120_000);
    const pick = PICK[info.project.name];
    const tag = `${info.project.name.slice(0, 3)}${Date.now().toString(36).slice(-5)}`;
    const staff = await createStaff(['super_admin']);
    const customer = await createCustomer();
    await adminSignIn(page, staff, `/admin/users/${await publicId(customer.email)}`);

    // 1. Suspend a customer (reason required).
    await page.getByRole('button', { name: 'Suspend', exact: true }).click();
    const suspend = page.getByRole('dialog');
    await suspend.getByLabel('Reason').fill('E2E: suspicious activity');
    await suspend.getByRole('button', { name: 'Suspend account' }).click();
    await expect(suspend).toBeHidden();

    // 2. Change a money rule: needs a written reason before Save is enabled.
    await page.goto('/admin/settings?group=limits');
    const card = page.getByRole('region', { name: 'Purchase limits' });
    await card.getByLabel('Largest single purchase (₦)').fill(pick.naira);
    const save = card.getByRole('button', { name: 'Save' });
    await expect(save).toBeDisabled();
    await card.getByLabel('Reason for the change').fill('E2E: lower the cap for testing');
    await save.click();
    await expect(card.getByText('Saved.')).toBeVisible();

    // 3. Save an integration key: shown masked, never in full.
    await page.goto('/admin/settings/integrations');
    const integ = page.getByRole('region', { name: pick.region });
    await integ.getByRole('button', { name: 'Edit keys' }).click();
    const keys = page.getByRole('dialog');
    await keys.getByLabel(pick.secret, { exact: true }).fill(`e2e_secret_${tag}_WXYZ`);
    await keys.getByRole('button', { name: 'Save' }).click();
    await expect(keys).toBeHidden();
    await expect(integ.getByText('****WXYZ')).toBeVisible();
    await expect(page.getByText(`e2e_secret_${tag}`)).toHaveCount(0);

    // 4. Create a custom role, then delete it.
    await page.goto('/admin/settings/roles'); // old link: opens Admin management › types
    await expect(page).toHaveURL(/\/admin\/admins\?tab=roles$/);
    await page.getByRole('button', { name: 'New role' }).click();
    const role = page.getByRole('dialog', { name: 'New role' });
    await role.getByLabel('Key', { exact: true }).fill(`e2e_${tag}`);
    await role.getByLabel('Name', { exact: true }).fill(`E2E ${tag}`);
    await role.getByRole('checkbox', { name: /View users/ }).check();
    await role.getByRole('button', { name: 'Create role' }).click();
    await expect(role).toBeHidden();
    const roleCard = page.getByRole('article', { name: `E2E ${tag}` });
    await roleCard.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete role' }).click();
    await expect(roleCard).toBeHidden();

    // The audit log, filtered to this staff member, shows each action.
    await page.goto(`/admin/system?actor=${await publicId(staff.email)}`);
    for (const action of [
      'users.suspend',
      'settings.update',
      'integration.update',
      'role.create',
      'role.delete',
    ])
      await expect(page.getByRole('button', { name: action, exact: true }).first()).toBeVisible();

    // The detail view shows what changed, including the written reason.
    await page.getByRole('button', { name: 'settings.update', exact: true }).first().click();
    const detail = page.getByRole('dialog', { name: 'settings.update' });
    await expect(detail.getByText('E2E: lower the cap for testing')).toBeVisible();
    await expect(detail.getByText(`${pick.naira}00`)).toBeVisible();
    await qualityGates(page);
    await detail.getByRole('button', { name: 'Close dialog' }).click();

    // Nothing in the log holds the secret.
    const leaked = await db('audit_logs').where('after', 'like', `%e2e_secret_${tag}%`).first();
    expect(leaked).toBeUndefined();

    // Restore shared state for other specs.
    await db('integrations').where({ provider: pick.provider }).del();
    await db('settings')
      .where({ key: pick.setting })
      .update({
        value: JSON.stringify({ maxPerTransaction: 50_000_000 }),
      });
  });

  test('reports: switch reports, group by week and download a CSV', async ({ page }) => {
    const staff = await createStaff(['finance']);
    await adminSignIn(page, staff, '/admin/reports');
    await expect(page.getByRole('heading', { name: 'Sales by day' }).first()).toBeVisible();
    await page.getByLabel('Group by').selectOption('week');
    await expect(page.getByRole('heading', { name: 'Sales by week' }).first()).toBeVisible();
    await page.getByRole('tab', { name: 'Profit' }).click();
    await expect(page.getByText('Gross profit')).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'CSV' }).click();
    expect((await download).suggestedFilename()).toMatch(
      /^nine-profit-\d{4}-\d\d-\d\d-to-.*\.csv$/,
    );
    await qualityGates(page);
  });

  test('support staff only see what their role allows', async ({ page }) => {
    const staff = await createStaff(['support']);
    await adminSignIn(page, staff);
    const nav = page.getByRole('navigation', { name: 'Admin', exact: true });
    if (await nav.isVisible()) {
      await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
      await expect(nav.getByRole('link', { name: 'Reports' })).toHaveCount(0);
    }
    for (const path of ['/admin/settings', '/admin/reports', '/admin/system']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: 'You can’t open this page' })).toBeVisible();
    }
  });

  test('the account badge shows which side is active', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'the name and role show from tablet width up');
    const staff = await createStaff(['super_admin']);
    const { id } = await db('users').where({ email: staff.email }).first('id');
    await db('user_profiles')
      .insert({ user_id: id, avatar_url: '/brand/emblem.svg' })
      .onConflict('user_id')
      .merge();
    await adminSignIn(page, staff);
    const badge = page.getByRole('button', { name: /Account menu for/ });
    await expect(page.getByTestId('account-role')).toHaveText('Super admin');
    await expect(badge.locator('img')).toHaveCount(1);
    await expect(badge.getByTitle('Admin console')).toHaveCount(1);

    await page.goto('/app');
    await expect(page.getByTestId('account-role')).toHaveText('Customer');
    await expect(badge.locator('img')).toHaveCount(0);
    await expect(badge.getByTitle('Admin console')).toHaveCount(0);

    // With a customer photo added, the customer side shows that one instead of initials.
    await page.goto('/app/settings/profile');
    await expect(page.getByRole('heading', { name: 'Customer photo' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Admin photo' })).toBeVisible();
    await page.locator('#customer-avatar-file').setInputFiles({
      name: 'me.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      ),
    });
    await expect(page.getByText('Photo updated.')).toBeVisible();
    await expect(badge.locator('img')).toHaveAttribute('src', /kind=customer/);
    await page.goto('/admin');
    await expect(badge.locator('img')).toHaveAttribute('src', '/brand/emblem.svg');
  });
});

test('VTpass keys are edited on the Integrations page like the others', async ({ page }, info) => {
  // Saving would change the VTpass keys every other test uses, so this stops short of a good
  // save: it checks the form, a refused save, and the connection test with the saved keys.
  test.skip(info.project.name !== 'desktop', 'one viewport is enough');
  const staff = await createStaff(['super_admin']);
  await adminSignIn(page, staff, '/admin/settings/integrations');
  const card = page.getByRole('region', { name: 'VTpass' });
  await expect(card.getByRole('link', { name: 'More settings' })).toBeVisible();
  await card.getByRole('button', { name: 'Edit keys' }).click();
  const dialog = page.getByRole('dialog', { name: 'VTpass keys' });
  for (const label of ['API key', 'Public key', 'Secret key'])
    await expect(dialog.getByLabel(label, { exact: true })).toBeVisible();
  const env = dialog.getByLabel('Environment');
  await expect(env).toBeVisible();
  await env.selectOption('live');
  await expect(dialog.getByLabel('Custom base URL')).toHaveCount(0);
  await env.selectOption('custom');
  // Blank the URL so the save is refused and the test server's saved keys stay as they are.
  await dialog.getByLabel('Custom base URL').fill('');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Enter the base URL.')).toBeVisible();
  await qualityGates(page);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await card.getByRole('button', { name: 'Test' }).click();
  await expect(card.getByText(/^Connected\. Balance ₦/)).toBeVisible();
});

test('typing a new key switches a provider on, even one saved while off', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough');
  await db('integrations').where({ provider: 'flutterwave' }).del();
  const staff = await createStaff(['super_admin']);
  await adminSignIn(page, staff, '/admin/settings/integrations');
  const card = page.getByRole('region', { name: 'Flutterwave' });
  await card.getByRole('button', { name: 'Edit keys' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Secret key', { exact: true }).fill('FLWSECK_TEST-e2e1111');
  const sw = dialog.getByRole('switch', { name: 'Use Flutterwave' });
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await sw.click(); // saved deliberately switched off
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(card.getByText('Off', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Edit keys' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('switch', { name: 'Use Flutterwave' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await dialog.getByLabel('Secret key', { exact: true }).fill('FLWSECK_TEST-e2e2222');
  await expect(dialog.getByRole('switch', { name: 'Use Flutterwave' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await db('integrations').where({ provider: 'flutterwave' }).del();
});

test('admin points the mobile apps at a test server', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough');
  const staff = await createStaff(['super_admin']);
  await adminSignIn(page, staff, '/admin/settings?group=platform');
  const card = page.getByRole('region', { name: 'Mobile app server' });
  await card.getByRole('switch', { name: 'Send the apps to the test server' }).click();
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByText('Enter the test server URL first')).toBeVisible();
  await card.getByRole('textbox', { name: 'Test server' }).fill('https://test.thenineenergy.com/');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByText('Saved.')).toBeVisible();
  const boot = await (await page.request.get('/api/v1/bootstrap')).json();
  expect(boot.appServer).toEqual({ url: 'https://test.thenineenergy.com' });
  await qualityGates(page);
  await db('settings')
    .where({ key: 'app.server' })
    .update({ value: JSON.stringify({ liveUrl: '', testUrl: '', useTest: false }) });
});

test('the dashboard shows the total held in customer wallets', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough');
  const staff = await createStaff(['super_admin']);
  await adminSignIn(page, staff, '/admin');
  // Other tests move money at the same time, so check the shape, not an exact amount.
  const row = page.getByRole('listitem').filter({ hasText: 'Customer wallets (total held)' });
  await expect(row).toContainText(/₦[\d,]+\.\d\d/);
  await expect(row).toContainText(/\d[\d,]* of [\d,]+ hold money/);
  await row.getByRole('link', { name: 'Customer wallets (total held)' }).click();
  await expect(page).toHaveURL(/\/admin\/wallet$/);
  await expect(page.getByText('Total in customer wallets')).toBeVisible();
});

test('every Wallets tab downloads as CSV and Excel', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough');
  const staff = await createStaff(['super_admin']);
  await adminSignIn(page, staff, '/admin/wallet');
  for (const [tab, name, file] of [
    ['Overview', 'customer-wallets', 'overview'],
    ['Fundings', 'fundings', 'fundings'],
    ['Adjustments', 'adjustments', 'adjustments'],
    ['Ledger', 'ledger', 'ledger'],
    ['Reconciliation', 'wallet-reconciliation', 'reconciliation'],
  ]) {
    await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
    for (const [kind, ext] of [
      ['CSV', 'csv'],
      ['Excel', 'xlsx'],
    ]) {
      const wait = page.waitForEvent('download');
      await page.getByRole('button', { name: `Download ${name} as ${kind}` }).click();
      // The server names the file: wallets-<tab>-<date>.<ext>
      expect((await wait).suggestedFilename()).toMatch(
        new RegExp(`^wallets-${file}-\\d{4}-\\d{2}-\\d{2}\\.${ext}$`),
      );
    }
  }
  await qualityGates(page);
});
