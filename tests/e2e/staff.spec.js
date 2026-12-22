import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import { createCustomer, createStaff, db } from './helpers/db.js';
import { adminSignIn, qualityGates } from './helpers/admin.js';

/** A ticket from a customer, straight into the database. */
async function ticket() {
  const u = await createCustomer();
  const reference = `TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const [id] = await db('support_tickets').insert({
    reference,
    user_id: u.id,
    subject: 'Token not received',
    category: 'transaction',
    status: 'awaiting_support',
  });
  await db('ticket_messages').insert({
    ticket_id: id,
    author_id: u.id,
    body: 'I paid for electricity and got no token.',
  });
  return reference;
}

test('supervisor oversees an agent’s ticket, coaches them and makes an announcement', async ({
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Full flow once; layout is checked below.');
  test.setTimeout(120_000);
  const ref = await ticket();
  const agent = await createStaff(['support']);
  agent.lastName = `Agent${crypto.randomBytes(2).toString('hex')}`;
  agent.firstName = 'Tolu';
  await db('users')
    .where({ email: agent.email })
    .update({ first_name: agent.firstName, last_name: agent.lastName });
  const boss = await createStaff(['admin']);
  const agentCtx = await browser.newContext();
  const bossCtx = await browser.newContext();
  const a = await agentCtx.newPage();
  const b = await bossCtx.newPage();

  // The agent replies, then leaves a staff-only note.
  await adminSignIn(a, agent, `/admin/support/${ref}`);
  await a.getByLabel('Message to the customer').fill('So sorry! Checking with the provider now.');
  await a.getByRole('button', { name: 'Send reply' }).click();
  await expect(a.getByText('Reply sent')).toBeVisible();
  await a.getByRole('tab', { name: 'Internal note' }).click();
  await a.getByLabel('Note for staff').fill('Provider says delivered; asked them to resend.');
  await a.getByRole('button', { name: 'Add note' }).click();
  await expect(a.getByTestId('internal-note')).toContainText('asked them to resend');
  await expect(a.getByRole('list', { name: 'Ticket activity' })).toContainText(
    'added an internal note',
  );

  // The supervisor reads exactly what the agent wrote.
  await adminSignIn(b, boss, '/admin/support/activity?days=7');
  await b
    .getByRole('button', { name: `${agent.firstName} ${agent.lastName}`, exact: true })
    .filter({ visible: true })
    .click();
  await expect(
    b.getByRole('article', { name: `Reply on ${ref}` }).getByText('So sorry! Checking'),
  ).toBeVisible();
  await expect(b.getByRole('article', { name: `Internal note on ${ref}` })).toBeVisible();

  // ...and coaches them from the ticket.
  await b.goto(`/admin/support/${ref}`);
  await b.getByLabel('Assignee').selectOption({ label: `${agent.firstName} ${agent.lastName}` });
  await expect(b.getByText('Ticket updated')).toBeVisible();
  await b.getByRole('link', { name: `Message ${agent.firstName} about this ticket` }).click();
  const dialog = b.getByRole('dialog', { name: 'New message' });
  await expect(dialog.getByLabel('Subject')).toHaveValue(`About ticket ${ref}`);
  await dialog
    .getByRole('textbox', { name: /^Message/ })
    .fill('Great apology. Next time give a time estimate too.');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(b.getByRole('heading', { name: `About ticket ${ref}` })).toBeVisible();

  // The agent sees it in Messages and replies.
  await a.goto('/admin');
  await expect(a.getByRole('link', { name: /Messages/ }).getByLabel('1 unread')).toBeVisible();
  await a.getByRole('link', { name: /Messages/ }).click();
  await a.getByRole('link', { name: new RegExp(`About ticket ${ref}`) }).click();
  await expect(a.getByText('Great apology.')).toBeVisible();
  await a.getByLabel('Reply').fill('Thanks, will do.');
  await a.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(a.getByText('Thanks, will do.')).toBeVisible();

  // Announcement to the support team, acknowledged by the agent.
  await b.goto('/admin/messages');
  await b.getByRole('button', { name: 'New announcement' }).click();
  const ann = b.getByRole('dialog', { name: 'New announcement' });
  await ann.getByLabel('Send to').selectOption({ label: 'Everyone with Support' });
  await ann.getByLabel('Subject').fill('Greeting script');
  await ann.getByRole('textbox', { name: /^Message/ }).fill('Greet customers by first name.');
  await ann.getByRole('button', { name: 'Send' }).click();
  await expect(b.getByRole('heading', { name: /Acknowledged: \d+ of \d+/ })).toBeVisible();

  await a.goto('/admin/messages');
  await a.getByRole('link', { name: /Greeting script/ }).click();
  await a.getByRole('button', { name: 'I’ve read this' }).click();
  await expect(a.getByText(/You acknowledged this on/)).toBeVisible();
  await agentCtx.close();
  await bossCtx.close();
});

test('messages page works on every screen size', async ({ page }) => {
  const staff = await createStaff(['support']);
  await adminSignIn(page, staff, '/admin/messages');
  await expect(page.getByRole('heading', { name: 'Messages', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'New message' }).click();
  await expect(page.getByRole('dialog', { name: 'New message' })).toBeVisible();
  await page.keyboard.press('Escape');
  await qualityGates(page);
});
