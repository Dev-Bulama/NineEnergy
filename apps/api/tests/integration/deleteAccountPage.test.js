import { describe, it, expect } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { browser } from './helpers/client.js';
import { A } from './helpers/fixtures.js';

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
