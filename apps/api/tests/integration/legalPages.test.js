import { describe, it, expect } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { browser } from './helpers/client.js';
import { A } from './helpers/fixtures.js';
import { TERMS_BODY, REFUND_BODY } from '../../src/content/legal.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const visitor = browser(app);

/** Google Play asks for a public web page explaining how to delete an account. */
describe('public "Delete your account" page', () => {
  it('is readable without signing in, with steps and an email route', async () => {
    const res = await visitor.get(`${A}/cms/pages/delete-account`);
    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Delete your account');
    const text = JSON.stringify(res.body.body);
    expect(text).toContain('Settings, then Profile');
    expect(text).toContain('support@thenineenergy.com');
    expect(res.body.body.some((b) => b.type === 'ol')).toBe(true);
  });

  it('is in the sitemap, has its own title and is linked from the footer', async () => {
    expect((await visitor.get('/sitemap.xml')).text).toContain('/delete-account</loc>');
    const footer = await visitor.get(`${A}/cms/blocks/footer`);
    const legal = footer.body.links.columns.find((c) => c.title === 'Legal');
    expect(legal.links.map((l) => l.href)).toContain('/delete-account');
  });
});

describe('legal pages are final', () => {
  it.each(['terms', 'refund-policy', 'privacy'])('%s has no draft notice', async (slug) => {
    const res = await visitor.get(`${A}/cms/pages/${slug}`);
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body.body);
    expect(text).not.toMatch(/DRAFT|placeholder/);
    expect(res.body.body.some((b) => b.type === 'notice')).toBe(false);
  });

  it('the privacy policy no longer mentions removed features', async () => {
    const text = JSON.stringify((await visitor.get(`${A}/cms/pages/privacy`)).body.body);
    expect(text).not.toMatch(/cashback|account tier|withdrawals/i);
    expect(text).toContain('gift points');
  });

  it('the terms say failed purchases are refunded and points have no cash value', () => {
    // From the defaults: other tests edit the live terms page.
    expect(JSON.stringify(TERMS_BODY)).toContain('no cash value');
    expect(JSON.stringify(REFUND_BODY)).toContain('returned to your wallet automatically');
  });
});
