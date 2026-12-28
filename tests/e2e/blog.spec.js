import sharp from 'sharp';
import { test, expect } from '@playwright/test';
import { createStaff } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

const picture = async () =>
  sharp({ create: { width: 1600, height: 900, channels: 3, background: '#1d4ed8' } })
    .png()
    .toBuffer();

test('staff write and publish a post; visitors read it on /blog', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(120_000);
  const title = `Pay your electricity in seconds ${info.project.name}`;
  const editor = await createStaff(['content_manager']);
  await adminSignIn(page, editor, '/admin/blog');
  await expect(page.getByRole('heading', { name: 'Blog', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'New post' }).first().click();

  await page.getByLabel('Title').fill(title);
  await page
    .getByLabel('Summary')
    .fill('Buy prepaid units from the app and get your token at once.');
  await page.getByLabel('Post text').fill('Buying units takes three steps.\n\n');
  await page.getByRole('button', { name: 'Numbered list' }).click();
  await page.keyboard.type('Open the app');
  await page.getByRole('button', { name: 'Bold' }).click();
  await page.getByTestId('cover-file').setInputFiles({
    name: 'cover.png',
    mimeType: 'image/png',
    buffer: await picture(),
  });
  await page.getByLabel('Describe the picture').fill('A prepaid meter');
  await page.getByLabel('Category').fill('Tips');
  if (process.env.SHOTS_DIR)
    await page.screenshot({
      path: `${process.env.SHOTS_DIR}/blog-editor-${info.project.name}.png`,
    });
  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.getByLabel('Preview').getByRole('listitem')).toContainText('Open the app');
  await qualityGates(page);

  // Saved as a draft first: not on the blog yet.
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved')).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/blog\/\d+$/);

  await page.getByRole('switch', { name: 'Published' }).click();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Post published')).toBeVisible();
  await page.goto('/admin/blog');
  const row = page
    .getByRole('list', { name: 'Posts' })
    .getByRole('listitem')
    .filter({ hasText: title });
  await expect(row.getByText('Published', { exact: true })).toBeVisible();
  await qualityGates(page);

  // A visitor finds it on /blog and opens it.
  const visitor = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage();
  await visitor.goto('/blog');
  await expect(visitor.getByRole('heading', { level: 1 })).toHaveText(
    'What’s new at The Nine Energy',
  );
  await qualityGates(visitor);
  if (process.env.SHOTS_DIR)
    await visitor.screenshot({ path: `${process.env.SHOTS_DIR}/blog-${info.project.name}.png` });
  await visitor
    .getByRole('group', { name: 'Categories' })
    .getByRole('button', { name: 'Tips' })
    .click();
  await visitor
    .getByRole('list', { name: 'Posts' })
    .getByRole('link', { name: new RegExp(title) })
    .click();
  await expect(visitor.getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(visitor).toHaveTitle(`${title} | The Nine Energy blog`);
  await expect(visitor.getByRole('img', { name: 'A prepaid meter' })).toBeVisible();
  if (process.env.SHOTS_DIR)
    await visitor.screenshot({
      path: `${process.env.SHOTS_DIR}/blog-post-${info.project.name}.png`,
      fullPage: true,
    });
  await expect(visitor.getByRole('article').locator('ol > li')).toContainText('Open the app');
  await expect(visitor.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', /wa\.me/);
  await qualityGates(visitor);
});
