import { test, expect } from '@playwright/test';
import { createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/** Careers: an admin posts a role in Admin › Career & Jobs; visitors find it and apply. */
test.describe.configure({ mode: 'serial' });

// Each viewport project cleans up only its own openings: they run side by side.
// eslint-disable-next-line no-empty-pattern -- Playwright needs a destructuring pattern here
test.afterAll(async ({}, info) => {
  const mine = () => db('job_openings').where('title', 'like', `E2E % ${info.project.name}`);
  await db('job_applications').whereIn('job_id', mine().select('id')).del();
  await mine().del();
});

test('admin posts a role; visitors see it, read it and apply by email', async ({ page }, info) => {
  test.setTimeout(90_000);
  const title = `E2E Field Engineer ${info.project.name}`;
  const staff = await createStaff(['content_manager']);
  await adminSignIn(page, staff, '/admin/careers');
  await expect(page.getByRole('heading', { name: 'Career & Jobs' })).toBeVisible();
  await qualityGates(page);

  await page.getByRole('button', { name: 'Create job listing' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create job listing' });
  await dialog.getByLabel('Job title').fill(title);
  await dialog.getByLabel('Department').fill('Operations');
  await dialog.getByLabel('Type').selectOption('contract');
  await dialog.getByLabel('Experience level').selectOption('senior');
  await dialog.getByLabel('Location').fill('Kano (on site)');
  await dialog.getByLabel('Summary').fill('Install and maintain prepaid meters across the North.');
  await dialog
    .getByLabel('Description')
    .fill(
      'You will visit customers and fix meters.\n\nYou bring:\n- 2 years in the field\n- A valid licence',
    );
  // With the on-site form off, saving without another way to apply is refused.
  await dialog.getByRole('switch', { name: 'Application form on the site' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(
    dialog.getByText('Turn on the application form, or add an email address or a link'),
  ).toBeVisible();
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
  await expect(row.getByText('Senior', { exact: true })).toBeVisible();
  // The list can be searched.
  await page.getByRole('searchbox', { name: 'Search listings' }).fill('Field Engineer');
  await expect(row).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search listings' }).fill('no such job zzz');
  await expect(row).toBeHidden();
  await page.getByRole('searchbox', { name: 'Search listings' }).fill('');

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

test('people apply on the site with a CV; the hiring team reads it', async ({ page }, info) => {
  test.setTimeout(90_000);
  const title = `E2E Customer Advocate ${info.project.name}`;
  const editor = await createStaff(['content_manager']);
  await adminSignIn(page, editor, '/admin/content/careers'); // old link still works
  await page.getByRole('button', { name: 'Create job listing' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create job listing' });
  await dialog.getByLabel('Job title').fill(title);
  await dialog.getByLabel('Department').fill('Support');
  await dialog.getByLabel('Summary').fill('Help customers by chat and phone.');
  await dialog.getByLabel('Description').fill('Answer customers kindly and quickly.');
  await expect(dialog.getByRole('switch', { name: 'Application form on the site' })).toBeChecked();
  await dialog.getByRole('switch', { name: 'Show on the careers page' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  const slug = (await db('job_openings').where({ title }).first('slug')).slug;

  await page.context().clearCookies();
  await page.goto(`/careers/${slug}`);
  await page.getByRole('link', { name: 'Apply for this role' }).click();
  const form = page.locator('#apply');
  await expect(form.getByRole('heading', { name: `Apply for ${title}` })).toBeInViewport();
  await form.getByLabel('Full name').fill('Chidi Okafor');
  await form.getByLabel('Email').fill(`chidi.${info.project.name}@example.com`);
  await form.getByLabel('Phone number').fill('0803 555 0101');
  await form.getByLabel('Where you live').fill('Enugu');
  await form.getByRole('checkbox').check();
  await form.getByRole('button', { name: 'Send application' }).click();
  await expect(form.getByText('Attach your CV as a PDF.')).toBeVisible();
  await form.getByLabel('CV file (PDF)').setInputFiles({
    name: 'Chidi CV.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
  });
  await expect(form.getByTestId('cv-name')).toHaveText('Chidi CV.pdf');
  await qualityGates(page);
  await form.getByRole('button', { name: 'Send application' }).click();
  await expect(page.getByText('Application sent')).toBeVisible();
  await expect(page.getByText(/Thanks, Chidi!/)).toBeVisible();

  // The hiring team (Admin role) opens it, downloads the CV and shortlists.
  const hr = await createStaff(['admin']);
  await adminSignIn(page, hr, '/admin/careers');
  await expect(page.getByRole('heading', { name: 'Career & Jobs' })).toBeVisible();
  // From the listing straight to its applications.
  await page.getByRole('button', { name: `Applications for “${title}”` }).click();
  await expect(page.getByRole('tab', { name: 'Applications' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('Chidi');
  await page
    .getByRole('button', { name: /Chidi Okafor/ })
    .first()
    .click();
  const drawer = page.getByRole('dialog', { name: 'Chidi Okafor' });
  await expect(drawer.getByText('Chidi CV.pdf')).toBeVisible();
  const download = page.waitForEvent('download');
  await drawer.getByRole('button', { name: 'Download CV' }).click();
  expect((await download).suggestedFilename()).toBe('Chidi CV.pdf');
  await drawer.getByLabel('Status').selectOption('shortlisted');
  await drawer.getByLabel('Team notes').fill('Strong phone manner.');
  await qualityGates(page);
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  const row = await db('job_applications')
    .where({ full_name: 'Chidi Okafor' })
    .orderBy('id', 'desc')
    .first();
  expect(row.status).toBe('shortlisted');
  if (process.env.SHOTS_DIR)
    await page.screenshot({
      path: `${process.env.SHOTS_DIR}/applications-${info.project.name}.png`,
    });
});
