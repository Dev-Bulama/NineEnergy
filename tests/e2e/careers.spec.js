import { test, expect } from '@playwright/test';
import { createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/** Careers: an admin posts a role in Admin › Content › Careers; visitors find it and apply. */
test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
  await db('job_openings').where('title', 'like', 'E2E %').del();
});

test('admin posts a role; visitors see it, read it and apply by email', async ({ page }, info) => {
  test.setTimeout(90_000);
  const title = `E2E Field Engineer ${info.project.name}`;
  const staff = await createStaff(['content_manager']);
  await adminSignIn(page, staff, '/admin/content/careers');
  await expect(page.getByRole('heading', { name: 'Content' })).toBeVisible();
  await qualityGates(page);

  await page.getByRole('button', { name: 'Add an opening' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add an opening' });
  await dialog.getByLabel('Job title').fill(title);
  await dialog.getByLabel('Department').fill('Operations');
  await dialog.getByLabel('Type').selectOption('contract');
  await dialog.getByLabel('Location').fill('Kano (on site)');
  await dialog.getByLabel('Summary').fill('Install and maintain prepaid meters across the North.');
  await dialog
    .getByLabel('Description')
    .fill(
      'You will visit customers and fix meters.\n\nYou bring:\n- 2 years in the field\n- A valid licence',
    );
  // Saving without a way to apply is refused, next to the field.
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Add an email address or a link where people apply')).toBeVisible();
  await dialog.getByLabel('Application email').fill('jobs@thenineenergy.com');
  await dialog.getByRole('switch', { name: 'Show on the careers page' }).click();
  await qualityGates(page);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  const row = page
    .getByRole('list', { name: 'Openings' })
    .getByRole('listitem')
    .filter({ hasText: title });
  await expect(row.getByText('Live')).toBeVisible();

  // Public list, reached from the footer.
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Careers' }).click();
  await expect(page).toHaveURL(/\/careers$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Build the way Nigeria pays for energy',
  );
  const card = page.getByRole('link', { name: new RegExp(title) });
  await expect(card).toContainText('Contract');
  await expect(card).toContainText('Kano (on site)');
  await qualityGates(page);

  // Detail page: description as paragraphs and a list, and an Apply email with the role named.
  await card.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(page).toHaveTitle(`${title} | Careers | The Nine Energy`);
  await expect(
    page.getByRole('listitem').filter({ hasText: '2 years in the field' }),
  ).toBeVisible();
  const apply = page.getByRole('link', { name: 'Apply for this role' });
  await expect(apply).toHaveAttribute(
    'href',
    `mailto:jobs@thenineenergy.com?subject=${encodeURIComponent(`Application: ${title}`)}`,
  );
  await qualityGates(page);

  // A role taken down: its link explains, and points back to the list.
  const slug = new URL(page.url()).pathname.split('/').pop();
  await db('job_openings').where({ slug }).update({ is_published: false });
  await page.goto(`/careers/${slug}`);
  await expect(page.getByRole('heading', { name: 'This role isn’t open any more' })).toBeVisible();
  await page.getByRole('link', { name: 'See open roles' }).click();
  await expect(page).toHaveURL(/\/careers$/);
});
