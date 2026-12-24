import { test, expect } from '@playwright/test';
import sharp from 'sharp';
import { createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/**
 * Logos admins manage: partner logos (the sliding strip on the app's welcome screen) and a
 * service's own logo, replacing the one copied from VTpass.
 */
test.describe.configure({ mode: 'serial' });

const shots = process.env.SHOTS_DIR;
const png = async (label, color) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="200"><circle cx="90" cy="100" r="64" fill="${color}"/><text x="170" y="118" font-family="sans-serif" font-size="46" font-weight="700" fill="#111">${label}</text></svg>`,
    ),
  )
    .png()
    .toBuffer();

// Viewports run at the same time: each one only touches the partners named after it.
const mine = (info) => db('partners').where('name', 'like', `E2E % ${info.project.name}`);
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures argument
test.beforeAll(async ({}, info) => {
  await mine(info).del();
});
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures argument
test.afterAll(async ({}, info) => {
  await mine(info).del();
  if (info.project.name === 'desktop')
    await db('services').where({ code: 'mtn' }).update({ logo_path: null });
});

test('content manager adds, orders and hides partner logos; the app lists them', async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'writes shared rows; the layout check covers others');
  test.setTimeout(90_000);
  const staff = await createStaff(['content_manager']);
  await adminSignIn(page, staff, '/admin/content/partners');
  await expect(page.getByRole('heading', { name: 'Content' })).toBeVisible();

  const add = async (name, color, url = '') => {
    await page.getByRole('button', { name: 'Add a partner' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a partner' });
    await dialog.getByLabel('Partner name').fill(name);
    await dialog.getByLabel(/^Logo/).setInputFiles({
      name: 'logo.png',
      mimeType: 'image/png',
      buffer: await png(name.slice(4), color),
    });
    if (url) await dialog.getByLabel('Link (optional)').fill(url);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
  };
  const a = `E2E Alpha ${info.project.name}`;
  const b = `E2E Beta ${info.project.name}`;
  await add(a, '#E63946', 'https://example.com/alpha');
  await add(b, '#1D7AF3');

  const list = page.getByRole('list', { name: 'Partners' });
  await expect(
    list.getByRole('listitem').filter({ hasText: a }).getByText('Showing'),
  ).toBeVisible();
  await expect(list.getByRole('img', { name: `${b} logo` })).toBeVisible();
  {
    await page.getByRole('button', { name: `Move ${b} up` }).click();
    // B now comes right before A (other partners may exist in the test database).
    await expect
      .poll(async () => {
        const rows = await list.getByRole('listitem').allInnerTexts();
        return rows.findIndex((t) => t.includes(b)) - rows.findIndex((t) => t.includes(a));
      })
      .toBe(-1);
  }
  await qualityGates(page);
  if (shots) await page.screenshot({ path: `${shots}/admin-partners-${info.project.name}.png` });

  let res = await request.get('/api/v1/partners');
  let names = (await res.json()).items
    .map((p) => p.name)
    .filter((n) => n.endsWith(info.project.name));
  expect(names).toEqual([b, a]);

  await page.getByRole('button', { name: `Edit ${b}` }).click();
  const edit = page.getByRole('dialog', { name: 'Edit partner' });
  await edit.getByRole('switch', { name: 'Show in the app' }).click();
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(list.getByRole('listitem').filter({ hasText: b }).getByText('Hidden')).toBeVisible();
  res = await request.get('/api/v1/partners');
  names = (await res.json()).items.map((p) => p.name).filter((n) => n.endsWith(info.project.name));
  expect(names).toEqual([a]);
});

test('the partners page fits phones and tablets', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop', 'covered above');
  const staff = await createStaff(['content_manager']);
  await adminSignIn(page, staff, '/admin/content/partners');
  await expect(page.getByRole('button', { name: 'Add a partner' })).toBeVisible();
  await qualityGates(page);
  await page.getByRole('button', { name: 'Add a partner' }).click();
  await expect(page.getByRole('dialog', { name: 'Add a partner' })).toBeVisible();
  await qualityGates(page);
  if (shots) await page.screenshot({ path: `${shots}/admin-partners-${info.project.name}.png` });
});

test('an admin uploads a sharper MTN logo, then goes back to the VTpass one', async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one viewport is enough for the catalogue');
  test.setTimeout(90_000);
  const staff = await createStaff(['admin']);
  await adminSignIn(page, staff, '/admin/vtpass/catalogue');
  await page.getByRole('button', { name: /mtn · \d+ plans/ }).click();
  await page
    .getByLabel('Upload a logo for MTN')
    .setInputFiles({ name: 'mtn.png', mimeType: 'image/png', buffer: await png('MTN', '#FFCC00') });
  await expect(page.getByText('New logo saved for MTN')).toBeVisible();
  await expect(page.getByText('Logo: uploaded here')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/admin-service-logo.png` });
  const svc = await (await request.get('/api/v1/catalogue/mtn')).json();
  const image = svc.service?.image ?? svc.image;
  expect(image).toMatch(/^\/media\/services\/.+\.png$/);
  expect((await request.get(image)).status()).toBe(200);

  await page.getByRole('button', { name: 'Use VTpass logo' }).click();
  await expect(page.getByText('MTN uses the VTpass logo again')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use VTpass logo' })).toBeHidden();
});

test('the hero phones show the brand emblem', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop' || !shots, 'screenshots only');
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: `${shots}/home-hero.png` });
});
