import { describe, it, expect, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, lastAudit } = fixtures(db, app);
afterAll(() => db.destroy());

async function openTicket(u) {
  const t = await u.c.post(`${A}/support/tickets`, {
    subject: 'Data not delivered',
    category: 'transaction',
    message: 'I bought 2GB but nothing arrived.',
  });
  expect(t.status).toBe(201);
  return t.body.ticket.reference;
}

describe('ticket oversight', () => {
  it('internal notes stay with staff; replies show who wrote them; timeline records it all', async () => {
    const u = await customer({ name: ['Bisi', 'Ade'] });
    const ref = await openTicket(u);
    const agent = await staff(['support']);
    await agent.c.patch(`${A}/admin/tickets/${ref}`, { assignedTo: agent.publicId });
    const reply = await agent.c.post(`${A}/admin/tickets/${ref}/reply`, {
      message: 'Sorry about that, checking now.',
    });
    expect(reply.status).toBe(200);
    const note = await agent.c.post(`${A}/admin/tickets/${ref}/notes`, {
      message: 'VTpass shows delivered; ask network to confirm.',
    });
    expect(note.status).toBe(201);
    expect(await lastAudit('tickets.note')).toBeTruthy();

    const view = note.body;
    const msgs = view.messages;
    expect(msgs).toHaveLength(3);
    expect(msgs[1]).toMatchObject({ internal: false, fromStaff: true, authorId: agent.publicId });
    expect(msgs[1].authorName).toMatch(/\S+ \S+/);
    expect(msgs[2]).toMatchObject({ internal: true });
    const steps = view.timeline.map((t) => t.text);
    expect(steps[0]).toBe('Customer opened the ticket');
    expect(steps.some((s) => s.startsWith('assigned it to'))).toBe(true);
    expect(steps.some((s) => s.startsWith('replied to the customer'))).toBe(true);
    expect(steps).toContain('added an internal note');

    // The customer sees the reply as "Support team" and never sees the note.
    const mine = (await u.c.get(`${A}/support/tickets/${ref}`)).body.ticket;
    expect(mine.messages).toHaveLength(2);
    expect(JSON.stringify(mine)).not.toMatch(/VTpass shows|internal|authorName/);
    expect(mine.messages[1].author).toBe('Support team');
    // A note doesn't change the ticket's status or wake the customer.
    expect(mine.status).toBe('awaiting_customer');
  });

  it('supervisors see each agent’s activity and their replies word for word', async () => {
    const u = await customer();
    const ref = await openTicket(u);
    const agent = await staff(['support']);
    await agent.c.post(`${A}/admin/tickets/${ref}/reply`, { message: 'Please hold on.' });

    // Agents can't see the supervisor view.
    expect((await agent.c.get(`${A}/admin/support/activity`)).status).toBe(403);

    const boss = await staff(['admin']);
    const act = await boss.c.get(`${A}/admin/support/activity?days=7`);
    expect(act.status).toBe(200);
    const row = act.body.staff.find((s) => s.id === agent.publicId);
    expect(row).toMatchObject({ replies: 1, notes: 0, tickets: 1, firstResponses: 1 });
    expect(row.avgFirstResponseMinutes).toBeGreaterThanOrEqual(0);

    const said = await boss.c.get(`${A}/admin/support/activity/${agent.publicId}`);
    expect(said.status).toBe(200);
    expect(said.body.items[0]).toMatchObject({
      body: 'Please hold on.',
      internal: false,
      ticket: { reference: ref },
    });

    const filtered = await boss.c.get(`${A}/admin/tickets?repliedBy=${agent.publicId}`);
    expect(filtered.body.items.map((t) => t.reference)).toEqual([ref]);
  });
});
