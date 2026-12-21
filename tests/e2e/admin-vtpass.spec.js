import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { TOTP, Secret } from 'otpauth';
import { createStaff, createCustomer, db } from './helpers/db.js';

async function adminSignIn(page, staff, next = '/admin/vtpass') {
  await page.goto('/admin/login');
  await page.getByLabel('Email or phone number').fill(staff.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
  await page
    .getByLabel('Code')
    .fill(new TOTP({ secret: Secret.fromBase32(staff.secret) }).generate());
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Admin console' })).toBeVisible();
  await page.goto(next);
}

const noSerious = async (page) =>
  expect(
    // Toasts are checked while static in components.spec; mid-animation they read as low contrast.
    (
      await new AxeBuilder({ page })
        .exclude('[role="status"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
    ).violations.filter((v) => ['serious', 'critical'].includes(v.impact)),
  ).toEqual([]);

test.describe('admin: VTpass', () => {
  test('overview shows the VTpass balance and float coverage; connection is masked and testable', async ({
    page,
  }) => {
    const staff = await createStaff(['super_admin']);
    await adminSignIn(page, staff);
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(page.getByTestId('vtpass-balance')).toHaveText(/^₦[\d,]+\.\d\d$/);
    await expect(page.getByText('Float coverage')).toBeVisible();
    await noSerious(page);

    await page.getByRole('link', { name: 'Connection' }).click();
    await expect(page.getByText('****0003').first()).toBeVisible(); // secret key, masked
    await page.getByRole('button', { name: 'Test connection' }).click();
    await expect(page.getByText(/Balance ₦[\d,]+\.\d\d · 6 categories/)).toBeVisible();
    await noSerious(page);
  });

  // Each viewport project works on its own service and plan, since projects run in parallel.
  const PICK = {
    desktop: ['Glo', 'airtel-data', 'airt-1000', 'Airtel Data 1000 Naira - 1.5GB - 30 Days'],
    tablet: ['9mobile', 'airtel-data', 'airt-100', 'Airtel Data 100 Naira - 75MB - 1Day'],
    mobile: ['GOtv', 'dstv', 'dstv-yanga', 'DStv Yanga N2,565'],
  };

  test('catalogue: import diff, toggle a service, override a price', async ({ page }, info) => {
    const [svc, plans, planCode, planName] = PICK[info.project.name];
    const staff = await createStaff(['admin']);
    await adminSignIn(page, staff, '/admin/vtpass/catalogue');
    await page.getByRole('button', { name: 'Import from VTpass' }).click();
    const dialog = page.getByRole('dialog', { name: 'Review VTpass changes' });
    await expect(dialog.getByText('Price changes', { exact: true }).first()).toBeVisible();
    await dialog.getByRole('button', { name: 'Apply import' }).click();
    await expect(page.getByText(/Catalogue imported/)).toBeVisible();

    const glo = page.getByRole('switch', { name: `${svc} on sale` });
    await expect(glo).toHaveAttribute('aria-checked', 'true');
    await glo.click();
    await expect(glo).toHaveAttribute('aria-checked', 'false');
    await glo.click();
    await expect(glo).toHaveAttribute('aria-checked', 'true');

    await page.getByRole('button', { name: new RegExp(` ${plans} · `) }).click();
    // The plan table scrolls inside its card; the page itself never scrolls sideways.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
    await page.getByLabel(`Override price for ${planName}`).fill('990');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('cell', { name: '₦990.00' })).toBeVisible();
    await noSerious(page);
    // Restore for other specs
    await db('service_variations').where({ code: planCode }).update({ price_override: null });
  });

  test('imports a VTpass CSV export and reconciles it', async ({ page }, info) => {
    const ext = `E2E-EXT-${info.project.name}-${Date.now()}`;
    const c = await createCustomer({ balance: 500_000 });
    const staff = await createStaff(['admin']);
    await adminSignIn(page, staff, '/admin/vtpass/imports');
    const csv = [
      'Transaction ID,Request ID,Product,Phone,Amount,Commission,Total Amount,Status,Date',
      `${ext},2026122112${info.project.name}x,MTN Airtime VTU,08055555555,500,15,485,Delivered,21/12/2026 12:00`,
      'E2E-BAD-1,,MTN Airtime VTU,08011111111,abc,0,0,Delivered,21/12/2026 12:01',
    ].join('\n');
    await page.locator('#vt-file').setInputFiles({
      name: 'vtpass-export.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    });
    await expect(page.getByText(/2 rows ·/)).toBeVisible();
    await expect(page.getByText('1 invalid')).toBeVisible();
    await page.getByRole('button', { name: 'Import 1 rows' }).click();
    await expect(page.getByText('Import complete')).toBeVisible();
    await noSerious(page);

    await page.getByRole('link', { name: 'Review reconciliation' }).click();
    await page.getByRole('tab', { name: /VTpass only/ }).click();
    const row = page.getByText(ext).locator('visible=true');
    await expect(row).toBeVisible();
    await page
      .locator('tr, li', { hasText: ext })
      .locator('visible=true')
      .first()
      .getByRole('button', { name: 'Attach' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Attach to a customer' });
    await dialog.getByLabel('Customer email or account ID').fill(c.email);
    await dialog.getByRole('button', { name: 'Attach' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(ext)).toHaveCount(0);
    await noSerious(page);
  });

  test('refunds need a second approver (maker-checker)', async ({ page, browser }) => {
    // A customer buys airtime; we then make VTpass's copy disagree so it shows as a mismatch.
    const c = await createCustomer({ balance: 500_000 });
    const shopper = await browser.newPage();
    await shopper.goto('/login');
    await shopper.getByLabel('Email or phone number').fill(c.email);
    await shopper.getByRole('textbox', { name: 'Password', exact: true }).fill(c.password);
    await shopper.getByRole('button', { name: 'Sign in' }).click();
    await expect(shopper).toHaveURL(/\/app/);
    const reference = await shopper.evaluate(async () => {
      await fetch('/api/v1/auth/csrf', { credentials: 'include' });
      const csrf = document.cookie.match(/nine_csrf=([^;]+)/)[1];
      const r = await fetch('/api/v1/purchases', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': decodeURIComponent(csrf) },
        body: JSON.stringify({
          service: 'mtn',
          beneficiary: '08011111111',
          amount: 25_000,
          pin: '2580',
        }),
      });
      return (await r.json()).transaction.reference;
    });
    await shopper.close();
    const t = await db('transactions').where({ reference }).first();
    expect(t.status).toBe('successful');
    await db('vtpass_transactions')
      .where({ matched_transaction_id: t.id })
      .update({ status: 'failed' });
    const balance = async () =>
      Number((await db('wallets').where({ user_id: t.user_id }).first('balance')).balance);
    const paid = await balance();

    // Maker: finance staff A requests the refund. No money moves yet.
    const maker = await createStaff(['finance']);
    await adminSignIn(page, maker, '/admin/vtpass/reconciliation');
    const row = page.locator('tr, li', { hasText: reference }).locator('visible=true').first();
    await row.getByRole('button', { name: 'Request refund' }).click();
    const ask = page.getByRole('dialog', { name: 'Request a refund' });
    await ask.getByLabel('Note (required)').fill('VTpass shows failed');
    await ask.getByRole('button', { name: 'Request refund' }).click();
    await expect(page.getByText(/Refund requested/)).toBeVisible();
    expect(await balance()).toBe(paid);
    await page.getByRole('tab', { name: /Refund approvals/ }).click();
    const own = page.locator('tr, li', { hasText: reference }).locator('visible=true').first();
    await expect(own.getByText('Your request: another approver must decide')).toBeVisible();
    await expect(own.getByRole('button', { name: 'Approve refund' })).toHaveCount(0);
    await noSerious(page);

    // Checker: finance staff B approves. The customer is credited once.
    await page.context().clearCookies();
    const checker = await createStaff(['finance']);
    await adminSignIn(page, checker, '/admin/vtpass/reconciliation');
    await page.getByRole('tab', { name: /Refund approvals/ }).click();
    await page
      .locator('tr, li', { hasText: reference })
      .locator('visible=true')
      .first()
      .getByRole('button', { name: 'Approve refund' })
      .click();
    const approve = page.getByRole('dialog', { name: 'Approve refund' });
    await approve.getByLabel('Note').fill('Confirmed on VTpass');
    await approve.getByRole('button', { name: 'Approve refund' }).click();
    await expect(page.getByText(/Approved\. Refunded/)).toBeVisible();
    await expect(
      page.locator('tr, li', { hasText: reference }).locator('visible=true'),
    ).toHaveCount(0);
    expect(await balance()).toBe(paid + Number(t.total));
    expect((await db('transactions').where({ id: t.id }).first()).status).toBe('reversed');
  });
});
