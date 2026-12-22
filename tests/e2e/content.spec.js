import { newContext } from './helpers/context.js';
import { test, expect } from '@playwright/test';
import sharp from 'sharp';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/** Stage 8: banners made in Admin › Content show to the right customers, and are counted. */

async function signIn(page, u, next = '/app') {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email or phone number').fill(u.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`${next}$`));
}

/** Call the admin API from the signed-in admin page (cookies + CSRF header). */
const adminApi = (page, method, path, body) =>
  page.evaluate(
    async ([m, p, b]) => {
      const csrf = document.cookie.match(/(?:^|; )nine_csrf=([^;]*)/)?.[1];
      const r = await fetch(`/api/v1${p}`, {
        method: m,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(csrf ? { 'X-CSRF-Token': decodeURIComponent(csrf) } : {}),
        },
        body: b ? JSON.stringify(b) : undefined,
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [method, path, body],
  );

/** Let entry animations (dialog pop-in) finish before checking contrast. */
const settled = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.effect?.getTiming().iterations === Infinity || a.playState !== 'running'),
  );

const gates = async (page) => {
  await settled(page);
  await qualityGates(page);
};

const flyer = () =>
  sharp({
    create: { width: 1200, height: 900, channels: 3, background: { r: 251, g: 188, b: 4 } },
  })
    .composite([
      {
        input: Buffer.from(
          '<svg width="1200" height="900"><rect x="80" y="80" width="1040" height="740" rx="40" fill="#111"/><text x="600" y="480" font-size="120" font-family="sans-serif" fill="#FBBC04" text-anchor="middle">-20% data</text></svg>',
        ),
      },
    ])
    .png()
    .toBuffer();

test.describe('content engine', () => {
  test('a pop-up made in admin shows on the targeted customer’s dashboard and is counted', async ({
    browser,
  }, info) => {
    const tag = `${info.project.name}-${Date.now() % 1e6}`;
    const customer = await createCustomer();
    const staff = await createStaff(['content_manager']);

    const admin = await (await newContext(browser)).newPage();
    await adminSignIn(admin, staff, '/admin/content');
    await expect(admin.getByRole('heading', { name: 'Content', exact: true })).toBeVisible();
    await gates(admin);
    await admin.getByRole('link', { name: 'New banner' }).click();
    await expect(admin.getByRole('heading', { name: 'New banner' })).toBeVisible();

    await admin.getByLabel('Name (staff only)').fill(`E2E flyer ${tag}`);
    await admin.locator('input[type=file]').setInputFiles({
      name: 'flyer.png',
      mimeType: 'image/png',
      buffer: await flyer(),
    });
    await expect(admin.getByText('1200 × 900 px')).toBeVisible();
    await admin.getByLabel('Image description').fill('Twenty percent off data');
    await admin.getByLabel('Title').fill(`Data deal ${tag}`);
    await admin.getByLabel('Text', { exact: true }).fill('This week only, on every network.');
    await admin.getByLabel('Button text').fill('Buy data');
    await admin.getByLabel('Button link').fill('service:data');
    await admin.getByRole('checkbox', { name: 'iOS' }).uncheck();
    await admin.getByRole('checkbox', { name: 'Android' }).uncheck();
    await admin.getByLabel('Audience').selectOption('users');
    await admin.getByLabel('Customers').fill(customer.email);
    await admin.getByLabel('Show it').selectOption('always');

    // The live preview renders the real component inside the frame.
    const frame = admin.frameLocator('iframe[title^="Preview"]');
    await expect(frame.getByRole('dialog', { name: `Data deal ${tag}` })).toBeVisible();
    await admin.getByRole('tab', { name: 'Phone' }).click();
    await expect(
      admin
        .frameLocator('iframe[title="Preview on a phone"]')
        .getByRole('link', { name: /Buy data/ }),
    ).toBeVisible();
    await gates(admin);

    await admin.getByRole('button', { name: 'Publish' }).click();
    await expect(admin.getByText('Banner published')).toBeVisible();
    await expect(admin.getByText('Live', { exact: true })).toBeVisible();
    const id = admin.url().split('/').pop();

    // Another customer doesn't get it…
    const other = await createCustomer();
    const otherPage = await (await newContext(browser)).newPage();
    await signIn(otherPage, other);
    await expect(otherPage.getByRole('heading', { name: /^Welcome, / })).toBeVisible();
    await expect(otherPage.getByRole('dialog', { name: `Data deal ${tag}` })).toHaveCount(0);

    // …the targeted one does, and the view and the dismissal are recorded.
    const page = await (await newContext(browser)).newPage();
    await signIn(page, customer);
    const dialog = page.getByRole('dialog', { name: `Data deal ${tag}` });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('img', { name: 'Twenty percent off data' })).toBeVisible();
    await expect(dialog.getByRole('link', { name: /Buy data/ })).toHaveAttribute(
      'href',
      '/app/buy/data',
    );
    await gates(page);
    await dialog.getByRole('button', { name: 'Not now' }).click();
    await expect(dialog).toHaveCount(0);

    const banner = await db('banners').where({ public_id: id }).first('id');
    await expect
      .poll(async () =>
        (await db('banner_events').where({ banner_id: banner.id }).select('type'))
          .map((e) => e.type)
          .sort(),
      )
      .toEqual(['dismiss', 'impression']);

    await admin.reload();
    // Analytics: one impression, one viewer, no clicks, on web.
    await expect(admin.getByRole('heading', { name: 'Analytics' })).toBeVisible();
    await expect(admin.getByRole('row', { name: 'Web 1 1 0 0%' })).toBeVisible();

    // Archived: it stops showing.
    await adminApi(admin, 'POST', `/admin/banners/${id}/status`, { status: 'archived' });
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Welcome, / })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('marquee, announcement, receipt slot and landing slide render where they belong', async ({
    browser,
  }, info) => {
    const tag = `${info.project.name}-${Date.now() % 1e6}`;
    const customer = await createCustomer({ balance: 500_000 });
    const staff = await createStaff(['content_manager']);
    const admin = await (await newContext(browser)).newPage();
    await adminSignIn(admin, staff, '/admin/content');

    const up = await admin.evaluate(
      async (b64) => {
        const csrf = document.cookie.match(/(?:^|; )nine_csrf=([^;]*)/)?.[1];
        const r = await fetch('/api/v1/admin/banners/images', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': decodeURIComponent(csrf) },
          body: JSON.stringify({ contentBase64: b64 }),
        });
        return r.json();
      },
      (await flyer()).toString('base64'),
    );
    const only = { kind: 'users', userIds: [customer.email] };
    const make = (b) =>
      adminApi(admin, 'POST', '/admin/banners', {
        platforms: ['web'],
        audience: only,
        frequency: { kind: 'always' },
        publish: true,
        ...b,
      });
    const results = await Promise.all([
      make({
        type: 'marquee',
        placement: 'home',
        name: `Ticker ${tag}`,
        body: `Gas delivery is free this weekend ${tag}`,
        style: { speed: 'slow', background: '#FBBC04', color: '#000000' },
      }),
      make({
        type: 'announcement',
        placement: 'top',
        name: `Notice ${tag}`,
        body: `Electricity tokens may be slow tonight ${tag}.`,
        style: { tone: 'warning' },
      }),
      make({
        type: 'inline',
        placement: 'receipt',
        name: `Receipt ad ${tag}`,
        title: `Refer a friend ${tag}`,
        body: 'Both of you get a bonus.',
        ctaText: 'Invite friends',
        ctaLink: '/app/referrals',
        image: up.image.key,
        imageWidth: up.image.width,
        imageHeight: up.image.height,
      }),
      make({
        type: 'inline',
        placement: 'purchase_success',
        name: `Success ad ${tag}`,
        title: `Set it and forget it ${tag}`,
        body: 'Schedule this top-up every week.',
        ctaText: 'Schedule',
        ctaLink: '/app/scheduled',
      }),
      make({
        type: 'hero',
        placement: 'landing',
        name: `Landing slide ${tag}`,
        audience: { kind: 'all' },
        title: `Power up ${tag}`,
        image: up.image.key,
        imageWidth: up.image.width,
        imageHeight: up.image.height,
        imageAlt: 'Data offer',
      }),
    ]);
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);

    const page = await (await newContext(browser)).newPage();
    await page.goto('/');
    const carousel = page.getByRole('region', { name: 'Promotions' });
    await expect(carousel).toBeVisible();
    await expect(carousel.getByRole('heading', { name: `Power up ${tag}` })).toBeAttached();

    await signIn(page, customer);
    const news = page.getByRole('region', { name: 'News' });
    await expect(news).toBeVisible();
    await expect(news).toContainText(`Gas delivery is free this weekend ${tag}`);
    await expect(page.getByRole('button', { name: 'Pause news ticker' })).toBeVisible();
    const bar = page.getByRole('region', { name: 'Announcement' });
    await expect(bar).toContainText(`Electricity tokens may be slow tonight ${tag}`);
    await gates(page);
    await bar.getByRole('button', { name: 'Dismiss announcement' }).click();
    await expect(bar).toHaveCount(0);

    // Receipt slot: on a successful transaction's receipt.
    await page.goto('/app/buy/airtime');
    await page.getByRole('textbox', { name: /^Phone number/ }).fill('08011111111');
    await page.getByRole('radio', { name: 'MTN' }).click();
    await page.getByRole('radio', { name: '₦500' }).click();
    await page.getByRole('button', { name: 'Pay now' }).click();
    const pin = page.getByRole('dialog', { name: 'Enter your PIN' });
    await pin.getByLabel('Transaction PIN').fill(customer.pin);
    await pin.getByRole('button', { name: 'Confirm payment' }).click();
    await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
    const ad = page.getByRole('complementary', { name: 'Promotion' });
    await expect(ad).toContainText(`Set it and forget it ${tag}`);
    await gates(page);
    // Opened later (not straight after paying), the receipt shows the receipt slot.
    await page.evaluate(() => window.history.replaceState(null, ''));
    await page.reload();
    await expect(ad).toContainText(`Refer a friend ${tag}`);
    await gates(page);

    // Leave nothing live for the specs that run after this one.
    for (const r of results)
      await adminApi(admin, 'POST', `/admin/banners/${r.body.id}/status`, { status: 'archived' });
  });

  test('site text, pages and FAQs are editable, and a new FAQ shows on /faqs', async ({
    browser,
  }, info) => {
    const tag = `${info.project.name}-${Date.now() % 1e6}`;
    const staff = await createStaff(['content_manager']);
    const admin = await (await newContext(browser)).newPage();
    await adminSignIn(admin, staff, '/admin/content/site');
    await expect(admin.getByRole('heading', { name: 'Hero (top of the page)' })).toBeVisible();
    await admin.getByLabel('Subtitle').fill('Edited, not saved');
    await expect(admin.getByText('Unsaved changes')).toBeVisible();
    await gates(admin);
    await admin.getByRole('button', { name: 'Discard' }).click();
    await expect(admin.getByText('Unsaved changes')).toHaveCount(0);

    // The hero picture is uploaded, not typed; both sizes are filled in (then discarded).
    await admin.getByLabel('Upload image for Style A').setInputFiles({
      name: 'hero.png',
      mimeType: 'image/png',
      buffer: await flyer(),
    });
    const styleA = admin.getByRole('group', { name: 'Style A' });
    await expect(styleA.getByLabel('Image (WebP)')).toHaveValue(/^\/media\/banners\/.+\.webp$/);
    await expect(styleA.getByLabel('Image (JPEG fallback)')).toHaveValue(
      /^\/media\/banners\/.+\.jpg$/,
    );
    await expect(admin.getByText('Unsaved changes')).toBeVisible();
    await admin.getByRole('button', { name: 'Discard' }).click();

    await admin.getByRole('link', { name: 'Pages' }).click();
    await admin.getByRole('button', { name: /Terms of Service/ }).click();
    await expect(admin.getByText('Legal text')).toBeVisible();
    await expect(admin.getByRole('switch', { name: 'Published' })).toBeDisabled();
    await gates(admin);

    await admin.getByRole('link', { name: 'FAQs' }).click();
    await admin.getByRole('button', { name: 'Add a question' }).click();
    const form = admin.getByRole('dialog', { name: 'Add a question' });
    // Its own category, so public.spec's per-category counts aren't disturbed.
    await form.getByLabel('Category').fill(`Test ${tag}`);
    await form.getByLabel('Question').fill(`Can I pay with USSD? ${tag}`);
    await form.getByLabel('Answer').fill('Yes, from the wallet funding screen.');
    await gates(admin);
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(admin.getByText(`Can I pay with USSD? ${tag}`)).toBeVisible();
    await gates(admin);

    const visitor = await (await newContext(browser)).newPage();
    await visitor.goto('/faqs');
    await expect(visitor.getByText(`Can I pay with USSD? ${tag}`)).toBeVisible();

    await admin.getByRole('button', { name: `Delete “Can I pay with USSD? ${tag}”` }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(admin.getByText(`Can I pay with USSD? ${tag}`)).toHaveCount(0);
  });
});
