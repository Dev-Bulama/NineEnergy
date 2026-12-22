import crypto from 'node:crypto';
import { HttpError } from '../lib/errors.js';
import { audit } from '../auth/audit.js';
import { notifyLater } from '../notifications/index.js';

/**
 * Internal staff messaging. Conversations: any staff member with one or more colleagues
 * (optionally about a ticket); everyone in it can reply and sees who has read it.
 * Announcements (staff.announce): to all staff or one role; one-way, and each person
 * acknowledges them, so managers can see who has read new instructions.
 */

const name = (u) => [u.first_name, u.last_name].filter(Boolean).join(' ');

/** Active staff, with their staff roles (the recipient picker). */
export async function staffDirectory(db) {
  const rows = await db('users as u')
    .join('user_roles as ur', 'ur.user_id', 'u.id')
    .join('roles as r', 'r.id', 'ur.role_id')
    .where('r.is_staff', true)
    .where('u.status', 'active')
    .orderBy(['u.first_name', 'u.last_name'])
    .select('u.id', 'u.public_id', 'u.first_name', 'u.last_name', 'r.name as role', 'r.label');
  const byUser = new Map();
  for (const r of rows) {
    const x = byUser.get(r.id) || { _id: Number(r.id), id: r.public_id, name: name(r), roles: [] };
    x.roles.push({ name: r.role, label: r.label });
    byUser.set(r.id, x);
  }
  const roles = await db('roles')
    .where({ is_staff: true })
    .orderBy('label')
    .select('name', 'label');
  return { staff: [...byUser.values()], roles };
}

async function audienceMembers(db, audience) {
  const { staff } = await staffDirectory(db);
  if (audience === 'all') return staff;
  const role = audience.slice('role:'.length);
  return staff.filter((s) => s.roles.some((r) => r.name === role));
}

export async function createThread(db, req, input) {
  const me = req.user;
  const { staff } = await staffDirectory(db);
  let members;
  let audience = null;
  if (input.announcement) {
    if (!req.access.permissions.includes('staff.announce'))
      throw new HttpError(403, 'FORBIDDEN', 'You don’t have permission to send announcements.');
    audience = input.audience;
    if (
      audience !== 'all' &&
      !(await db('roles')
        .where({ name: audience.slice(5), is_staff: true })
        .first('id'))
    )
      throw new HttpError(422, 'VALIDATION_ERROR', 'Pick who should get this.', {
        fields: { audience: 'Unknown staff role' },
      });
    members = await audienceMembers(db, audience);
    if (!members.some((m) => m._id === Number(me.id))) members.push({ _id: Number(me.id) });
  } else {
    const wanted = [...new Set(input.to)];
    members = staff.filter((s) => wanted.includes(s.id) && s._id !== Number(me.id));
    if (members.length !== wanted.filter((w) => w !== me.public_id).length || !members.length)
      throw new HttpError(422, 'VALIDATION_ERROR', 'Pick active staff members to message.', {
        fields: { to: 'Only active staff can be messaged' },
      });
    members.push({ _id: Number(me.id) });
  }
  if (input.ticketReference) {
    const ok = await db('support_tickets').where({ reference: input.ticketReference }).first('id');
    if (!ok)
      throw new HttpError(422, 'VALIDATION_ERROR', 'That ticket doesn’t exist.', {
        fields: { ticketReference: 'Ticket not found' },
      });
  }
  const publicId = crypto.randomUUID();
  await db.transaction(async (trx) => {
    const [threadId] = await trx('staff_threads').insert({
      public_id: publicId,
      kind: input.announcement ? 'announcement' : 'conversation',
      subject: input.subject,
      audience,
      ticket_reference: input.ticketReference || null,
      created_by: me.id,
    });
    const [messageId] = await trx('staff_messages').insert({
      thread_id: threadId,
      author_id: me.id,
      body: input.message,
    });
    await trx('staff_threads').where({ id: threadId }).update({ last_message_id: messageId });
    await trx('staff_thread_members').insert(
      members.map((m) => ({
        thread_id: threadId,
        user_id: m._id,
        last_read_at: m._id === Number(me.id) ? trx.fn.now() : null,
        last_read_message_id: m._id === Number(me.id) ? messageId : null,
        acknowledged_at: m._id === Number(me.id) ? trx.fn.now() : null,
      })),
    );
  });
  await audit(db, req, {
    action: input.announcement ? 'staff_message.announce' : 'staff_message.start',
    entityType: 'staff_thread',
    entityId: publicId,
    after: { subject: input.subject, audience, recipients: members.length - 1 },
  });
  for (const m of members)
    if (m._id !== Number(me.id))
      notifyLater(db, m._id, {
        category: 'system',
        type: input.announcement ? 'staff_announcement' : 'staff_message',
        title: input.announcement
          ? `Announcement: ${input.subject}`
          : `${name(me)} messaged you: ${input.subject}`,
        body: input.message.slice(0, 300),
        link: `/admin/messages/${publicId}`,
      });
  return getThread(db, req, publicId);
}

async function loadMembership(db, me, publicId) {
  const thread = await db('staff_threads').where({ public_id: publicId }).first();
  if (!thread) throw new HttpError(404, 'NOT_FOUND', 'Conversation not found.');
  const member = await db('staff_thread_members')
    .where({ thread_id: thread.id, user_id: me.id })
    .first();
  if (!member) throw new HttpError(404, 'NOT_FOUND', 'Conversation not found.');
  return { thread, member };
}

export async function getThread(db, req, publicId) {
  const me = req.user;
  const { thread } = await loadMembership(db, me, publicId);
  await db('staff_thread_members')
    .where({ thread_id: thread.id, user_id: me.id })
    .update({ last_read_at: db.fn.now(), last_read_message_id: thread.last_message_id });
  const [messages, members] = await Promise.all([
    db('staff_messages as m')
      .join('users as u', 'u.id', 'm.author_id')
      .where('m.thread_id', thread.id)
      .orderBy('m.id')
      .select('m.id', 'm.body', 'm.created_at', 'u.public_id', 'u.first_name', 'u.last_name'),
    db('staff_thread_members as tm')
      .join('users as u', 'u.id', 'tm.user_id')
      .where('tm.thread_id', thread.id)
      .orderBy('u.first_name')
      .select(
        'u.id',
        'u.public_id',
        'u.first_name',
        'u.last_name',
        'tm.last_read_at',
        'tm.last_read_message_id',
        'tm.acknowledged_at',
      ),
  ]);
  const mine = members.find((m) => Number(m.id) === Number(me.id));
  const isOwner = Number(thread.created_by) === Number(me.id);
  const announcement = thread.kind === 'announcement';
  // Read receipts: everyone in a conversation; for announcements, the sender and managers.
  const showReceipts =
    !announcement || isOwner || req.access.permissions.includes('staff.announce');
  return {
    id: thread.public_id,
    kind: thread.kind,
    subject: thread.subject,
    audience: thread.audience,
    ticketReference: thread.ticket_reference,
    createdAt: thread.created_at,
    canReply: !announcement || isOwner,
    acknowledgedAt: announcement ? mine?.acknowledged_at || null : null,
    messages: messages.map((m) => ({
      id: Number(m.id),
      body: m.body,
      createdAt: m.created_at,
      author: { id: m.public_id, name: name(m), me: m.public_id === me.public_id },
    })),
    members: showReceipts
      ? members.map((m) => ({
          id: m.public_id,
          name: name(m),
          me: Number(m.id) === Number(me.id),
          readLatest:
            m.last_read_message_id != null &&
            Number(m.last_read_message_id) >= Number(thread.last_message_id),
          lastReadAt: m.last_read_at,
          acknowledgedAt: announcement ? m.acknowledged_at : undefined,
        }))
      : null,
    memberCount: members.length,
  };
}

export async function replyThread(db, req, publicId, { message }) {
  const me = req.user;
  const { thread } = await loadMembership(db, me, publicId);
  if (thread.kind === 'announcement' && Number(thread.created_by) !== Number(me.id))
    throw new HttpError(
      409,
      'ANNOUNCEMENT_READ_ONLY',
      'Announcements can’t be replied to. Message the sender directly instead.',
    );
  await db.transaction(async (trx) => {
    const [messageId] = await trx('staff_messages').insert({
      thread_id: thread.id,
      author_id: me.id,
      body: message,
    });
    await trx('staff_threads')
      .where({ id: thread.id })
      .update({ last_message_at: trx.fn.now(), last_message_id: messageId });
    await trx('staff_thread_members')
      .where({ thread_id: thread.id, user_id: me.id })
      .update({ last_read_at: trx.fn.now(), last_read_message_id: messageId });
    // A follow-up to an announcement needs acknowledging again.
    if (thread.kind === 'announcement')
      await trx('staff_thread_members')
        .where({ thread_id: thread.id })
        .whereNot({ user_id: me.id })
        .update({ acknowledged_at: null });
  });
  await audit(db, req, {
    action: 'staff_message.reply',
    entityType: 'staff_thread',
    entityId: thread.public_id,
  });
  const others = await db('staff_thread_members')
    .where({ thread_id: thread.id })
    .whereNot({ user_id: me.id })
    .pluck('user_id');
  for (const uid of others)
    notifyLater(db, uid, {
      category: 'system',
      type: 'staff_message',
      title: `${name(me)} replied: ${thread.subject}`,
      body: message.slice(0, 300),
      link: `/admin/messages/${thread.public_id}`,
    });
  return getThread(db, req, publicId);
}

export async function acknowledge(db, req, publicId) {
  const { thread } = await loadMembership(db, req.user, publicId);
  if (thread.kind !== 'announcement')
    throw new HttpError(409, 'NOT_ANNOUNCEMENT', 'Only announcements are acknowledged.');
  await db('staff_thread_members').where({ thread_id: thread.id, user_id: req.user.id }).update({
    acknowledged_at: db.fn.now(),
    last_read_at: db.fn.now(),
    last_read_message_id: thread.last_message_id,
  });
  await audit(db, req, {
    action: 'staff_message.acknowledge',
    entityType: 'staff_thread',
    entityId: thread.public_id,
  });
  return getThread(db, req, publicId);
}

const unreadWhere = (q) =>
  q.where((w) =>
    w
      .whereNull('tm.last_read_message_id')
      .orWhereRaw('tm.last_read_message_id < t.last_message_id'),
  );

export async function listThreads(db, me, { page = 1, pageSize = 20, filter = 'all' } = {}) {
  const base = db('staff_threads as t')
    .join('staff_thread_members as tm', 'tm.thread_id', 't.id')
    .where('tm.user_id', me.id);
  if (filter === 'unread') unreadWhere(base);
  if (filter === 'announcements') base.where('t.kind', 'announcement');
  const [{ n }] = await base.clone().count({ n: '*' });
  const rows = await base
    .orderBy('t.last_message_at', 'desc')
    .orderBy('t.id', 'desc')
    .offset((page - 1) * pageSize)
    .limit(pageSize)
    .select('t.*', 'tm.last_read_message_id', 'tm.acknowledged_at');
  const ids = rows.map((r) => r.id);
  const [last, people] = ids.length
    ? await Promise.all([
        db('staff_messages as m')
          .join('users as u', 'u.id', 'm.author_id')
          .whereIn(
            'm.id',
            db('staff_messages').whereIn('thread_id', ids).groupBy('thread_id').max('id'),
          )
          .select('m.thread_id', 'm.body', 'u.first_name', 'u.last_name', 'u.id as author_id'),
        db('staff_thread_members as tm')
          .join('users as u', 'u.id', 'tm.user_id')
          .whereIn('tm.thread_id', ids)
          .select('tm.thread_id', 'u.id', 'u.first_name', 'u.last_name'),
      ])
    : [[], []];
  return {
    total: Number(n),
    page,
    pageSize,
    unread: await unreadCount(db, me),
    items: rows.map((t) => {
      const lm = last.find((m) => Number(m.thread_id) === Number(t.id));
      const others = people.filter(
        (p) => Number(p.thread_id) === Number(t.id) && Number(p.id) !== Number(me.id),
      );
      return {
        id: t.public_id,
        kind: t.kind,
        subject: t.subject,
        audience: t.audience,
        ticketReference: t.ticket_reference,
        lastMessageAt: t.last_message_at,
        unread:
          t.last_read_message_id == null ||
          Number(t.last_read_message_id) < Number(t.last_message_id),
        needsAck: t.kind === 'announcement' && !t.acknowledged_at,
        with:
          t.kind === 'announcement'
            ? null
            : others.slice(0, 3).map(name).join(', ') +
              (others.length > 3 ? ` +${others.length - 3}` : ''),
        preview: lm
          ? `${Number(lm.author_id) === Number(me.id) ? 'You' : lm.first_name}: ${lm.body.slice(0, 120)}`
          : '',
      };
    }),
  };
}

export async function unreadCount(db, me) {
  const [{ n }] = await unreadWhere(
    db('staff_threads as t')
      .join('staff_thread_members as tm', 'tm.thread_id', 't.id')
      .where('tm.user_id', me.id),
  ).count({ n: '*' });
  return Number(n);
}
