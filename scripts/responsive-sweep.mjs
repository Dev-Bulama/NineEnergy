/**
 * Responsive sweep: every public, customer and admin page at 12 widths (320–1920 px), phones
 * emulated with touch. For each page and width it reports:
 *  - sideways scroll, and the elements that stick out of the screen;
 *  - text cut off without an ellipsis;
 *  - tap targets smaller than 24×24 px on touch screens (WCAG 2.2 AA; inline text links excepted);
 *  - form fields under 16 px on phones (iPhones zoom the page in when they get focus);
 *  - fixed bars (bottom nav, cookie banner, chat button) covering each other or the page's
 *    last control;
 *  - console errors.
 * Needs the e2e server:  node scripts/e2e-server.mjs   then
 *   NODE_ENV=test node scripts/responsive-sweep.mjs [filter]
 * Exits 1 if anything is found; the full report goes to responsive-report.json (git-ignored path
 * given by REPORT, default the OS temp folder).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { TOTP, Secret } from 'otpauth';
import { createCustomer, createStaff, db } from '../tests/e2e/helpers/db.js';

if (process.env.NODE_ENV === 'production') throw new Error('Not for production.');
const BASE = process.env.BASE || 'http://127.0.0.1:4100';
const REPORT = process.env.REPORT || path.join(os.tmpdir(), 'responsive-report.json');
const only = process.argv[2] ? new RegExp(process.argv[2]) : null;
const PHONES = [320, 360, 375, 390, 414];
const LARGER = [600, 768, 820, 1024, 1280, 1440, 1920];

const browser = await chromium.launch({
  proxy: { server: process.env.HTTPS_PROXY || 'http://127.0.0.1:9', bypass: '127.0.0.1,localhost' },
});

async function context(touch) {
  const ctx = await browser.newContext({
    viewport: { width: touch ? 390 : 1280, height: 844 },
    isMobile: touch,
    hasTouch: touch,
    baseURL: BASE,
  });
  await ctx.addCookies([{ name: 'nine_consent', value: 'essential', url: BASE }]);
  return ctx;
}

async function apiCall(page, method, p, body) {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'nine_csrf')?.value;
  const res = await page.request.fetch(`/api/v1${p}`, {
    method,
    data: body,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf || '' },
  });
  if (!res.ok()) throw new Error(`${method} ${p}: ${res.status()}`);
  return res.json();
}

// ---- the checks, run inside the page ----
function inspect({ touch, phone }) {
  const vw = document.documentElement.clientWidth;
  const out = { overflow: 0, outside: [], clipped: [], small: [], zoom: [], covered: [] };
  const name = (el) => {
    const id = el.id ? `#${el.id}` : '';
    const cls =
      typeof el.className === 'string'
        ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}`
        : '';
    const text = (el.getAttribute('aria-label') || el.textContent || '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 30);
    return `${el.tagName.toLowerCase()}${id}${cls === '.' ? '' : cls} "${text}"`;
  };
  const visible = (el) => {
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // Inside something that scrolls or clips sideways on purpose (tables, carousels, drawers).
  const contained = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) return true;
      if (s.position === 'fixed' && /translate|matrix/.test(s.transform)) return true;
    }
    return false;
  };
  out.overflow = document.documentElement.scrollWidth - vw;
  const all = [...document.body.querySelectorAll('*')];
  for (const el of all) {
    if (!visible(el) || el.closest('[aria-hidden="true"]')) continue;
    const r = el.getBoundingClientRect();
    if (
      (r.right > vw + 1 || r.left < -1) &&
      !contained(el) &&
      getComputedStyle(el).position !== 'fixed'
    )
      out.outside.push(`${name(el)} ${Math.round(r.left)}..${Math.round(r.right)}`);
    const s = getComputedStyle(el);
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    // Text that spills out of its own box past the screen edge (e.g. nowrap on a phone).
    if (
      ownText &&
      el.clientWidth > 1 &&
      !contained(el) &&
      !/(auto|scroll|hidden|clip)/.test(s.overflowX)
    ) {
      const range = document.createRange();
      const right = Math.max(
        ...[...el.childNodes]
          .filter((t) => t.nodeType === 3 && t.textContent.trim())
          .map((t) => (range.selectNodeContents(t), range.getBoundingClientRect().right)),
      );
      if (right > vw + 1) out.outside.push(`text of ${name(el)} ends at ${Math.round(right)}`);
    }
    if (
      ownText &&
      /(hidden|clip)/.test(s.overflowX) &&
      el.scrollWidth > el.clientWidth + 1 &&
      s.textOverflow !== 'ellipsis' &&
      s.webkitLineClamp === 'none' &&
      el.clientWidth > 1 && // visually hidden (screen-reader only) text
      !el.matches('.sr-only, input, textarea, select')
    )
      out.clipped.push(name(el));
  }
  if (touch) {
    const targets = document.querySelectorAll(
      'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch], [role=checkbox], summary',
    );
    // The area a target can be tapped through: an input's label counts (tapping it works).
    const area = (el) => {
      const lab =
        el.closest('label') ||
        (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`));
      const r = el.getBoundingClientRect();
      if (!lab || !['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return r;
      const l = lab.getBoundingClientRect();
      if (lab.contains(el) || r.width <= 1) return l;
      return r.width * r.height >= l.width * l.height ? r : l;
    };
    const list = [...targets]
      .filter(visible)
      .map((el) => ({ el, r: area(el) }))
      .filter((t) => t.r.width > 1 && t.r.height > 1);
    for (const { el, r } of list) {
      if (r.width >= 24 && r.height >= 24) continue;
      // WCAG 2.5.8 exceptions: inline links in running text, and small targets with room around
      // them (a 24 px circle on the target's centre touches no other target).
      const inSentence = [...(el.parentElement?.childNodes || [])].some(
        (n) => n.nodeType === 3 && n.textContent.trim(),
      );
      if (
        el.tagName === 'A' &&
        getComputedStyle(el).display === 'inline' &&
        (inSentence || el.closest('p, li'))
      )
        continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const crowded = list.some(({ el: o, r: q }) => {
        if (o === el || o.contains(el) || el.contains(o)) return false;
        const dx = Math.max(q.left - cx, 0, cx - q.right);
        const dy = Math.max(q.top - cy, 0, cy - q.bottom);
        return Math.hypot(dx, dy) < 12;
      });
      if (crowded) out.small.push(`${name(el)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
  }
  if (phone) {
    for (const el of document.querySelectorAll(
      'input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=range]), select, textarea',
    )) {
      if (!visible(el) || el.getBoundingClientRect().width <= 1) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 16) out.zoom.push(`${name(el)} ${fs}px`);
    }
  }
  // Fixed bars overlapping each other.
  const fixed = all.filter(
    (el) =>
      visible(el) &&
      getComputedStyle(el).position === 'fixed' &&
      el.getBoundingClientRect().height < innerHeight * 0.6,
  );
  const top = fixed.filter((el) => !fixed.some((o) => o !== el && o.contains(el)));
  for (let i = 0; i < top.length; i++)
    for (let j = i + 1; j < top.length; j++) {
      const a = top[i].getBoundingClientRect();
      const b = top[j].getBoundingClientRect();
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 4 && iy > 4) out.covered.push(`${name(top[i])} overlaps ${name(top[j])}`);
    }
  const uniq = (a) => [...new Set(a)].slice(0, 8);
  for (const k of ['outside', 'clipped', 'small', 'zoom', 'covered']) out[k] = uniq(out[k]);
  return out;
}

// At the bottom of the page, the last control in <main> must not sit under a fixed bar.
async function lastControlReachable(page) {
  return page.evaluate(async () => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((r) => setTimeout(r, 120));
    const els = [
      ...document.querySelectorAll(
        'main a[href], main button, main input, main select, main textarea',
      ),
    ].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden';
    });
    const el = els.at(-1);
    if (!el) return null;
    el.scrollIntoView({ block: 'end' });
    await new Promise((r) => setTimeout(r, 120));
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(
      r.left + r.width / 2,
      Math.min(r.bottom - 2, innerHeight - 2),
    );
    window.scrollTo(0, 0);
    if (!hit || el.contains(hit) || hit.contains(el) || el.closest('label')?.contains(hit))
      return null;
    return `last control "${(el.textContent || el.getAttribute('aria-label') || el.name || '').trim().slice(0, 30)}" is under ${hit.tagName.toLowerCase()}.${String(hit.className).split(' ').slice(0, 2).join('.')}`;
  });
}

const report = [];
async function sweep(page, routes, touch) {
  const widths = touch ? PHONES : LARGER;
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 160)));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
  page.on(
    'response',
    (r) => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${new URL(r.url()).pathname}`),
  );
  for (const route of routes) {
    if (only && !only.test(route)) continue;
    errors.length = 0;
    await page.setViewportSize({ width: widths[0], height: 844 });
    await page.goto(route);
    await page
      .locator('main h1, h1')
      .first()
      .waitFor({ timeout: 10_000 })
      .catch(() => {});
    await page.waitForLoadState('networkidle').catch(() => {});
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: w < 600 ? 780 : 900 });
      await page.waitForTimeout(150);
      const r = await page.evaluate(inspect, { touch, phone: w < 768 });
      const under = touch ? await lastControlReachable(page) : null;
      if (under) r.covered.push(under);
      const issues = Object.fromEntries(
        Object.entries(r).filter(([k, v]) => (k === 'overflow' ? v > 0 : v.length)),
      );
      if (errors.length)
        issues.console = [...new Set(errors)].filter(
          (e) => !/favicon|ERR_ABORTED|Failed to load resource/.test(e),
        );
      if (!issues.console?.length) delete issues.console;
      if (Object.keys(issues).length) report.push({ route, width: w, ...issues });
    }
  }
}

// ---- data so every page has something on it ----
const customer = await createCustomer({ balance: 900_000 });
await db('users').where({ id: customer.id }).update({ tier: 'agent' });
customer.publicId = (await db('users').where({ id: customer.id }).first('public_id')).public_id;
const admin = await createStaff(['super_admin']);
// A long-titled opening, so /careers and its page are checked with real content.
await db('job_openings').where({ slug: 'sweep-senior-electrical-metering-engineer' }).del();
await db('job_openings').insert({
  slug: 'sweep-senior-electrical-metering-engineer',
  title: 'Senior Electrical Metering and Prepaid Infrastructure Engineer (Northern Region)',
  department: 'Field Operations',
  location: 'Kano, Kaduna and Abuja (on site, with travel)',
  employment_type: 'full_time',
  summary:
    'Lead installation and maintenance of prepaid meters across twelve distribution companies.',
  description: 'Paragraph one.\n\nYou bring:\n- Ten years in metering\n- A valid COREN licence',
  apply_email: 'careers.northern-region-recruitment@thenineenergy.com',
  closes_on: '2099-12-31',
  is_published: true,
  published_at: new Date(),
});

const PUBLIC = [
  '/',
  '/services',
  '/services/electricity',
  '/about',
  '/terms',
  '/privacy',
  '/refund-policy',
  '/faqs',
  '/careers',
  '/careers/sweep-senior-electrical-metering-engineer',
  '/contact',
  '/developers',
  '/login',
  '/signup',
  '/admin/login',
  '/forgot-password',
  '/reset-password?token=x',
  '/no-such-page',
];

async function signInCustomer(page) {
  await page.goto('/login?next=%2Fapp');
  await page.getByLabel('Email or phone number').fill(customer.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(customer.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/app$/);
}
async function signInAdmin(page) {
  await page.goto('/admin/login');
  await page.getByLabel('Email or phone number').fill(admin.email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(admin.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page
    .getByLabel('Code')
    .fill(new TOTP({ secret: Secret.fromBase32(admin.secret) }).generate());
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await page.getByRole('heading', { name: /^Welcome back/ }).waitFor();
}

let seeded;
async function customerRoutes(page) {
  if (!seeded) {
    const order = await apiCall(page, 'POST', '/purchases', {
      service: 'mtn',
      beneficiary: '08011111111',
      phone: '08011111111',
      amount: 20_000,
      pin: '2580',
    });
    const ticket = await apiCall(page, 'POST', '/support/tickets', {
      subject: 'Token not received',
      category: 'transaction',
      message: 'I bought a token this morning and it has not arrived yet.',
    });
    const batch = await apiCall(page, 'POST', '/bulk/preview', {
      category: 'airtime',
      csv: '08011111111,MTN,100\n0801,MTN,100',
    });
    seeded = {
      order: order.transaction.reference,
      ticket: ticket.ticket?.reference || ticket.reference,
      batch: batch.batch.id,
    };
  }
  return [
    '/app',
    '/app/services',
    '/app/buy/airtime',
    '/app/buy/data',
    '/app/buy/electricity-bill',
    '/app/buy/tv-subscription',
    '/app/buy/education',
    '/app/soon/gas',
    '/app/wallet',
    '/app/transactions',
    `/app/transactions/${seeded.order}`,
    '/app/notifications',
    '/app/scheduled',
    '/app/referrals',
    '/app/rewards',
    '/app/support',
    '/app/support/new',
    `/app/support/${seeded.ticket}`,
    '/app/bulk',
    `/app/bulk/${seeded.batch}`,
    '/app/settings',
    '/app/settings/profile',
    '/app/settings/security',
    '/app/settings/verification',
    '/app/settings/notifications',
    '/app/settings/beneficiaries',
    '/app/settings/developers',
  ];
}
const adminRoutes = () => [
  '/admin',
  '/admin/users',
  '/admin/users/kyc',
  '/admin/users/deletions',
  '/admin/users/upgrades',
  `/admin/users/${customer.publicId}`,
  '/admin/transactions',
  '/admin/transactions/refunds',
  `/admin/transactions/${seeded.order}`,
  '/admin/wallet',
  '/admin/promotions',
  '/admin/gas-oil',
  '/admin/support',
  `/admin/support/${seeded.ticket}`,
  '/admin/notifications',
  '/admin/reports',
  '/admin/settings',
  '/admin/settings/integrations',
  '/admin/settings/scripts',
  '/admin/settings/roles',
  '/admin/system',
  '/admin/content',
  '/admin/content/site',
  '/admin/content/pages',
  '/admin/content/faqs',
  '/admin/content/careers',
  '/admin/content/new',
  '/admin/vtpass',
  '/admin/vtpass/catalogue',
  '/admin/vtpass/imports',
  '/admin/vtpass/reconciliation',
  '/admin/vtpass/settings',
];

for (const touch of [true, false]) {
  const ctx = await context(touch);
  const page = await ctx.newPage();
  await sweep(page, PUBLIC, touch);
  await signInCustomer(page);
  await sweep(page, await customerRoutes(page), touch);
  await sweep(page, ['/', '/contact'], touch); // public header with a signed-in user
  await ctx.close();
  const actx = await context(touch);
  const apage = await actx.newPage();
  if (!touch) await new Promise((r) => setTimeout(r, 31_000)); // one 2FA code per 30 s
  await signInAdmin(apage);
  await sweep(apage, adminRoutes(), touch);
  await actx.close();
}

await browser.close();
await db.destroy();
fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
// Group: same issue on a route across widths reads as one line.
const lines = new Map();
for (const r of report)
  for (const [k, v] of Object.entries(r)) {
    if (k === 'route' || k === 'width') continue;
    for (const item of k === 'overflow' ? [`page ${v}px too wide`] : v) {
      const key = `${r.route} | ${k} | ${item.replace(/ -?\d+\.\.-?\d+$/, '')}`;
      lines.set(key, [...(lines.get(key) || []), r.width]);
    }
  }
for (const [k, w] of [...lines].sort()) console.log(`${k}  @ ${w.join(',')}`);
console.log(`\n${lines.size} distinct issue(s). Report: ${REPORT}`);
process.exit(lines.size ? 1 : 0);
