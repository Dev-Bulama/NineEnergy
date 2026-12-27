import { test, expect } from '@playwright/test';
import { createCustomer } from './helpers/db.js';

/**
 * Passkeys with Chrome's virtual authenticator (a pretend fingerprint reader that always
 * passes). Passkeys need a domain name, so this runs on localhost rather than 127.0.0.1.
 */
test('add a passkey in Security, then sign in with it', async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'One browser size is enough for the ceremony');
  const site = baseURL.replace('127.0.0.1', 'localhost');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  const u = await createCustomer({ balance: 0 });
  await page.goto(`${site}/login?next=/app/settings/security`);
  const essential = page.getByRole('button', { name: 'Essential only' });
  if (await essential.isVisible().catch(() => false)) await essential.click();
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Fingerprint and face sign-in' })).toBeVisible();
  await expect(page.getByText('No passkeys yet.')).toBeVisible();

  await page.getByRole('button', { name: 'Add a passkey' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a passkey' });
  await dialog.getByRole('textbox', { name: 'Password', exact: true }).fill('wrong-password-1');
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByText('Incorrect password')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(/^Passkey added\. Next time/)).toBeVisible();
  const list = page.getByRole('list', { name: 'Your passkeys' });
  await expect(list.getByText('Chrome on Linux')).toBeVisible();
  await expect(list.getByText('not used yet')).toBeVisible();

  // Sign out, then back in with the fingerprint.
  await page.context().clearCookies();
  await page.goto(`${site}/login?next=/app`);
  if (await essential.isVisible().catch(() => false)) await essential.click();
  await page.getByRole('button', { name: 'Use fingerprint or face' }).click();
  await expect(page).toHaveURL(`${site}/app`);

  await page.goto(`${site}/app/settings/security`);
  await expect(list.getByText(/last used/)).toBeVisible();
  await list.getByRole('button', { name: 'Remove Chrome on Linux' }).click();
  await expect(page.getByText('No passkeys yet.')).toBeVisible();
});
