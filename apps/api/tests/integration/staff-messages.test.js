import { describe, it, expect, afterAll } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { fixtures, A } from './helpers/fixtures.js';

const db = createDb();
const app = createApp({ db, webDistDir: '/nonexistent' });
const { customer, staff, lastAudit } = fixtures(db, app);
afterAll(() => db.destroy());

describe('staff messaging', () => {
  it('a conversation between staff, with unread counts, replies and read receipts', async () => {
    const boss = await staff(['admin']);
    const agent = await staff(['support']);
    const u = await customer();
    const t = await u.c.post(`${A}/support/tickets`, {
      subject: 'Refund please',
      category: 'wallet',
      message: 'I was charged twice.',
    });
    const ref = t.body.ticket.reference;

    const start = await boss.c.post(`${A}/admin/messages`, {
      to: [agent.publicId],
      subject: 'Tone on a refund ticket',
      message: 'Please apologise first, then explain the refund timeline.',
      ticketReference: ref,
    });
    expect(start.status).toBe(201);
    expect(start.body).toMatchObject({
      kind: 'conversation',
      ticketReference: ref,
      canReply: true,
    });
    expect(await lastAudit('staff_message.start')).toBeTruthy();
    const id = start.body.id;

    expect((await agent.c.get(`${A}/admin/messages/unread`)).body.count).toBe(1);
    const list = (await agent.c.get(`${A}/admin/messages`)).body;
    expect(list.items[0]).toMatchObject({ id, unread: true, subject: 'Tone on a refund ticket' });
    // The bell gets it too.
    await new Promise((r) => setTimeout(r, 50));
    const bell = await db('notifications')
      .join('users', 'users.id', 'notifications.user_id')
      .where('users.public_id', agent.publicId)
      .where('notifications.type', 'staff_message')
      .first('notifications.link');
    expect(bell.link).toBe(`/admin/messages/${id}`);

    const read = await agent.c.get(`${A}/admin/messages/${id}`);
    expect(read.body.members.find((m) => m.me).readLatest).toBe(true);
    expect((await agent.c.get(`${A}/admin/messages/unread`)).body.count).toBe(0);
    const reply = await agent.c.post(`${A}/admin/messages/${id}/reply`, {
      message: 'Understood, will do.',
    });
    expect(reply.status).toBe(200);
    expect(reply.body.messages).toHaveLength(2);
    expect((await boss.c.get(`${A}/admin/messages/unread`)).body.count).toBe(1);

    // Outsiders can't read it; customers can't reach messaging at all.
    const other = await staff(['finance']);
    expect((await other.c.get(`${A}/admin/messages/${id}`)).status).toBe(404);
    expect((await other.c.post(`${A}/admin/messages/${id}/reply`, { message: 'hi' })).status).toBe(
      404,
    );
    expect((await u.c.get(`${A}/admin/messages`)).status).toBe(403);
    // Customers can't be messaged.
    const bad = await boss.c.post(`${A}/admin/messages`, {
      to: [u.publicId],
      subject: 'Hi',
      message: 'x',
    });
    expect(bad.status).toBe(422);
  });

  it('announcements go to a role, are one-way and are acknowledged', async () => {
    const boss = await staff(['admin']);
    const a1 = await staff(['support']);
    const a2 = await staff(['support']);
    const fin = await staff(['finance']);

    expect(
      (
        await a1.c.post(`${A}/admin/messages`, {
          announcement: true,
          audience: 'all',
          subject: 'Nope',
          message: 'Agents can’t announce.',
        })
      ).status,
    ).toBe(403);

    const ann = await boss.c.post(`${A}/admin/messages`, {
      announcement: true,
      audience: 'role:support',
      subject: 'New greeting script',
      message: 'From Monday, greet customers by first name and give your own name.',
    });
    expect(ann.status).toBe(201);
    const id = ann.body.id;
    expect((await fin.c.get(`${A}/admin/messages/${id}`)).status).toBe(404);
    const seen = await a1.c.get(`${A}/admin/messages/${id}`);
    expect(seen.body).toMatchObject({ kind: 'announcement', canReply: false, members: null });
    expect(
      (await a1.c.post(`${A}/admin/messages/${id}/reply`, { message: 'ok' })).body.error.code,
    ).toBe('ANNOUNCEMENT_READ_ONLY');
    const ack = await a1.c.post(`${A}/admin/messages/${id}/acknowledge`);
    expect(ack.body.acknowledgedAt).toBeTruthy();

    const status = (await boss.c.get(`${A}/admin/messages/${id}`)).body.members;
    const byId = Object.fromEntries(status.map((m) => [m.id, m]));
    expect(byId[a1.publicId].acknowledgedAt).toBeTruthy();
    expect(byId[a2.publicId].acknowledgedAt).toBeNull();
    expect(status.length).toBeGreaterThanOrEqual(3);
  });
});
