import crypto from 'node:crypto';
import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/json.js';
import { saveUpload } from '../lib/uploads.js';
import { notifyLater } from '../notifications/index.js';
import { notifyStaff } from '../admin/workQueue.js';

/** Support tickets: customers open and reply; staff reply from the admin console (Stage 7). */

const newRef = () => `TKT-${crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 7)}`;
export const MAX_ATTACHMENTS = 3;

async function storeAttachments(db, ownerId, files = []) {
  if (files.length > MAX_ATTACHMENTS)
    throw new HttpError(422, 'VALIDATION_ERROR', `Attach up to ${MAX_ATTACHMENTS} files.`, {
      fields: { attachments: `Up to ${MAX_ATTACHMENTS} files` },
    });
  const saved = [];
  for (const f of files)
    saved.push(
      await saveUpload(db, {
        ownerId,
        purpose: 'ticket',
        fileName: f.fileName,
        contentBase64: f.contentBase64,
        field: 'attachments',
      }),
    );
  return saved.map((u) => ({ id: u.public_id, name: u.original_name, mime: u.mime, size: u.size }));
}

export async function createTicket(
  db,
  user,
  { subject, category, transactionReference, message, attachments },
) {
  let transactionId = null;
  if (transactionReference) {
    const t = await db('transactions')
      .where({ reference: transactionReference, user_id: user.id })
      .first('id');
    if (!t)
      throw new HttpError(422, 'VALIDATION_ERROR', 'That transaction isn’t on your account.', {
        fields: { transactionReference: 'Not found on your account' },
      });
    transactionId = t.id;
  }
  const files = await storeAttachments(db, user.id, attachments);
  const reference = newRef();
  await db.transaction(async (trx) => {
    const [id] = await trx('support_tickets').insert({
      reference,
      user_id: user.id,
      subject,
      category,
      transaction_id: transactionId,
      status: 'awaiting_support',
    });
    await trx('ticket_messages').insert({
      ticket_id: id,
      author_id: user.id,
      body: message,
      attachments: files.length ? JSON.stringify(files) : null,
    });
  });
  notifyLater(
    db,
    user.id,
    {
      category: 'support',
      type: 'ticket_opened',
      title: `Ticket ${reference} received`,
      body: `We’ve got your message about “${subject}” and will reply here.`,
      link: `/app/support/${reference}`,
    },
    { email: true },
  );
  notifyStaff(db, 'support.manage', {
    type: 'staff.ticket_new',
    title: `New ticket ${reference}`,
    body: `${user.first_name} ${user.last_name}: “${subject}”`.slice(0, 500),
    link: `/admin/support/${reference}`,
  });
  return getTicket(db, user, reference);
}

const ticketBase = (db) =>
  db('support_tickets as k')
    .leftJoin('transactions as t', 't.id', 'k.transaction_id')
    .select('k.*', 't.reference as transaction_reference');

const serializeTicket = (k) => ({
  reference: k.reference,
  subject: k.subject,
  category: k.category,
  status: k.status,
  transactionReference: k.transaction_reference || null,
  lastMessageAt: k.last_message_at,
  createdAt: k.created_at,
});

export async function listTickets(db, user) {
  const rows = await ticketBase(db)
    .where('k.user_id', user.id)
    .orderBy('k.last_message_at', 'desc')
    .limit(100);
  return rows.map(serializeTicket);
}

export async function getTicket(db, user, reference, { staff = false } = {}) {
  const q = ticketBase(db).where('k.reference', reference);
  if (!staff) q.where('k.user_id', user.id);
  const k = await q.first();
  if (!k) throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
  const messages = await db('ticket_messages as m')
    .join('users as u', 'u.id', 'm.author_id')
    .where('m.ticket_id', k.id)
    // Internal notes are for staff only.
    .modify((q) => staff || q.where('m.internal', false))
    .orderBy('m.id')
    .select('m.*', 'u.first_name', 'u.last_name', 'u.public_id as author_public_id');
  return {
    ...serializeTicket(k),
    messages: messages.map((m) => ({
      id: Number(m.id),
      fromStaff: Boolean(m.from_staff),
      // Customers see "Support" for staff replies, not the agent's name.
      author: m.from_staff && !staff ? 'Support team' : m.first_name,
      ...(staff && {
        internal: Boolean(m.internal),
        authorName: `${m.first_name} ${m.last_name}`.trim(),
        authorId: m.author_public_id,
      }),
      body: m.body,
      attachments: parseJson(m.attachments, []),
      createdAt: m.created_at,
    })),
  };
}

export async function replyTicket(
  db,
  user,
  reference,
  { message, attachments },
  { staff = false } = {},
) {
  const q = db('support_tickets').where({ reference });
  if (!staff) q.where({ user_id: user.id });
  const k = await q.first();
  if (!k) throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
  if (k.status === 'closed')
    throw new HttpError(
      409,
      'TICKET_CLOSED',
      'This ticket is closed. Open a new one if you still need help.',
    );
  const files = await storeAttachments(db, user.id, attachments);
  await db.transaction(async (trx) => {
    await trx('ticket_messages').insert({
      ticket_id: k.id,
      author_id: user.id,
      from_staff: staff,
      body: message,
      attachments: files.length ? JSON.stringify(files) : null,
    });
    await trx('support_tickets')
      .where({ id: k.id })
      .update({
        status: staff ? 'awaiting_customer' : 'awaiting_support',
        last_message_at: new Date(),
        ...(staff && !k.assigned_to ? { assigned_to: user.id } : {}),
      });
  });
  if (!staff)
    notifyStaff(
      db,
      'support.manage',
      {
        type: 'staff.ticket_reply',
        title: `Customer replied on ${k.reference}`,
        body: `“${k.subject}”`,
        link: `/admin/support/${k.reference}`,
      },
      { to: k.assigned_to ? [k.assigned_to] : null },
    );
  if (staff)
    notifyLater(
      db,
      k.user_id,
      {
        category: 'support',
        type: 'ticket_reply',
        title: `Reply on ${k.reference}`,
        body: `Support replied to “${k.subject}”.`,
        link: `/app/support/${k.reference}`,
      },
      { email: true },
    );
  return getTicket(db, user, reference, { staff });
}

export async function closeTicket(db, user, reference) {
  const n = await db('support_tickets')
    .where({ reference, user_id: user.id })
    .whereNot('status', 'closed')
    .update({ status: 'closed' });
  if (!n) throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
  return getTicket(db, user, reference);
}

/**
 * May this user download this attachment? The owner, the ticket's customer, or staff whose
 * role covers the file: KYC documents need kyc.review, ticket files support.manage, anything
 * else (avatars) users.read.
 */
export async function canReadUpload(db, user, upload, { isStaff, permissions = [] }) {
  if (Number(upload.owner_id) === Number(user.id)) return true;
  if (isStaff) {
    const has = (p) => permissions.includes(p);
    if (upload.purpose === 'kyc') return has('kyc.review');
    if (upload.purpose === 'ticket') return has('support.manage');
    return has('users.read');
  }
  if (upload.purpose !== 'ticket') return false;
  // A customer can read staff attachments on their own tickets.
  const msg = await db('ticket_messages as m')
    .join('support_tickets as k', 'k.id', 'm.ticket_id')
    .where('k.user_id', user.id)
    .where('m.internal', false)
    .where('m.attachments', 'like', `%${upload.public_id}%`)
    .first('m.id');
  return Boolean(msg);
}
