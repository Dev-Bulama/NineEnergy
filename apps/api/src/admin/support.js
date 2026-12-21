import { HttpError } from '../lib/errors.js';
import { audit } from '../auth/audit.js';
import { getSetting } from '../services/settings.js';
import { getTicket, replyTicket } from '../support/tickets.js';
import { notifyLater } from '../notifications/index.js';

/** Admin › Support: the ticket inbox, assignment, statuses, SLA timers and canned replies. */

const name = (first, last) => [first, last].filter(Boolean).join(' ');
const escapeLike = (q) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
const OPEN = ['open', 'awaiting_support', 'awaiting_customer'];

/**
 * SLA: when the ball is in support's court, a reply is due `hours[priority]` after the
 * customer's last message. Other statuses have no timer.
 */
export function slaFor(ticket, hours, now = new Date()) {
  if (!['open', 'awaiting_support'].includes(ticket.status)) return null;
  const h = Number(hours?.[ticket.priority] ?? hours?.normal ?? 8);
  const dueAt = new Date(new Date(ticket.last_message_at).getTime() + h * 3_600_000);
  return { dueAt, breached: now > dueAt, minutesLeft: Math.round((dueAt - now) / 60_000) };
}

/** Staff who can work tickets (for the assignment picker). */
export async function supportAgents(db) {
  const rows = await db('users as u')
    .join('user_roles as ur', 'ur.user_id', 'u.id')
    .join('role_permissions as rp', 'rp.role_id', 'ur.role_id')
    .join('permissions as p', 'p.id', 'rp.permission_id')
    .where('p.key', 'support.manage')
    .where('u.status', 'active')
    .distinct('u.id', 'u.public_id', 'u.first_name', 'u.last_name')
    .orderBy('u.first_name');
  return rows.map((u) => ({ id: u.public_id, name: name(u.first_name, u.last_name), _id: u.id }));
}

function inboxQuery(db, me, { status, assignee, priority, category, q }) {
  const query = db('support_tickets as k')
    .join('users as u', 'u.id', 'k.user_id')
    .leftJoin('users as a', 'a.id', 'k.assigned_to');
  if (status === 'open') query.whereIn('k.status', OPEN);
  else if (status) query.where('k.status', status);
  if (assignee === 'me') query.where('k.assigned_to', me.id);
  else if (assignee === 'unassigned') query.whereNull('k.assigned_to');
  else if (assignee) query.where('a.public_id', assignee);
  if (priority) query.where('k.priority', priority);
  if (category) query.where('k.category', category);
  if (q) {
    const like = escapeLike(q);
    query.where((w) =>
      w
        .where('k.reference', q.toUpperCase())
        .orWhere('k.subject', 'like', like)
        .orWhere('u.email', 'like', like)
        .orWhereRaw("CONCAT(u.first_name, ' ', u.last_name) LIKE ?", [like]),
    );
  }
  return query;
}

export async function listInbox(db, me, filters) {
  const { page = 1, pageSize = 25 } = filters;
  const hours = await getSetting(db, 'support.sla');
  const base = inboxQuery(db, me, filters);
  const [{ n }] = await base.clone().count({ n: '*' });
  const rows = await base
    .clone()
    // Waiting on support first, oldest wait first; everything else newest first.
    .orderByRaw("FIELD(k.status, 'awaiting_support', 'open') DESC")
    .orderByRaw("CASE WHEN k.status IN ('awaiting_support','open') THEN k.last_message_at END ASC")
    .orderBy('k.last_message_at', 'desc')
    .offset((page - 1) * pageSize)
    .limit(pageSize)
    .select(
      'k.*',
      'u.public_id as user_public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'a.public_id as assignee_id',
      'a.first_name as assignee_first',
      'a.last_name as assignee_last',
    );

  // Queue counters are global (ignoring filters) so the tabs always tell the truth.
  const waiting = await db('support_tickets')
    .whereIn('status', ['open', 'awaiting_support'])
    .select('id', 'status', 'priority', 'last_message_at', 'assigned_to');
  const counts = await db('support_tickets').groupBy('status').select('status').count({ n: '*' });
  const byStatus = Object.fromEntries(counts.map((c) => [c.status, Number(c.n)]));
  return {
    total: Number(n),
    page,
    pageSize,
    summary: {
      open: OPEN.reduce((s, k) => s + (byStatus[k] || 0), 0),
      awaitingSupport: waiting.length,
      breached: waiting.filter((t) => slaFor(t, hours)?.breached).length,
      unassigned: waiting.filter((t) => !t.assigned_to).length,
      mine: waiting.filter((t) => Number(t.assigned_to) === Number(me.id)).length,
      byStatus,
    },
    items: rows.map((k) => ({
      reference: k.reference,
      subject: k.subject,
      category: k.category,
      status: k.status,
      priority: k.priority,
      user: { id: k.user_public_id, name: name(k.first_name, k.last_name), email: k.email },
      assignee: k.assignee_id
        ? { id: k.assignee_id, name: name(k.assignee_first, k.assignee_last) }
        : null,
      sla: slaFor(k, hours),
      lastMessageAt: k.last_message_at,
      createdAt: k.created_at,
    })),
  };
}

async function loadTicket(db, reference) {
  const k = await db('support_tickets')
    .where({ reference: String(reference).slice(0, 20) })
    .first();
  if (!k) throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
  return k;
}

export async function ticketDetail(db, me, reference) {
  const k = await loadTicket(db, reference);
  const hours = await getSetting(db, 'support.sla');
  const [ticket, customer, assignee, recent] = await Promise.all([
    getTicket(db, me, reference, { staff: true }),
    db('users as u')
      .leftJoin('wallets as w', 'w.user_id', 'u.id')
      .where('u.id', k.user_id)
      .first(
        'u.public_id',
        'u.first_name',
        'u.last_name',
        'u.email',
        'u.phone',
        'u.status',
        'u.kyc_tier',
        'u.created_at',
        'w.balance',
      ),
    k.assigned_to
      ? db('users').where({ id: k.assigned_to }).first('public_id', 'first_name', 'last_name')
      : null,
    db('support_tickets')
      .where({ user_id: k.user_id })
      .whereNot({ id: k.id })
      .orderBy('id', 'desc')
      .limit(5)
      .select('reference', 'subject', 'status', 'created_at'),
  ]);
  return {
    ...ticket,
    priority: k.priority,
    sla: slaFor(k, hours),
    assignee: assignee
      ? { id: assignee.public_id, name: name(assignee.first_name, assignee.last_name) }
      : null,
    customer: {
      id: customer.public_id,
      name: name(customer.first_name, customer.last_name),
      email: customer.email,
      phone: customer.phone,
      status: customer.status,
      kycTier: customer.kyc_tier,
      balance: customer.balance == null ? null : Number(customer.balance),
      joinedAt: customer.created_at,
    },
    otherTickets: recent.map((t) => ({
      reference: t.reference,
      subject: t.subject,
      status: t.status,
      createdAt: t.created_at,
    })),
  };
}

const snapshot = (k) => ({
  status: k.status,
  priority: k.priority,
  assignedTo: k.assigned_to == null ? null : Number(k.assigned_to),
});

export async function staffReply(db, req, reference, { message, status, attachments }) {
  const k = await loadTicket(db, reference);
  await replyTicket(db, req.user, reference, { message, attachments }, { staff: true });
  if (status && status !== 'awaiting_customer')
    await db('support_tickets').where({ id: k.id }).update({ status });
  const after = await loadTicket(db, reference);
  await audit(db, req, {
    action: 'tickets.reply',
    entityType: 'support_ticket',
    entityId: k.reference,
    before: snapshot(k),
    after: snapshot(after),
  });
  return ticketDetail(db, req.user, reference);
}

export async function updateTicket(db, req, reference, input) {
  const k = await loadTicket(db, reference);
  const row = {};
  if (input.status) row.status = input.status;
  if (input.priority) row.priority = input.priority;
  let newAssignee = null;
  if (input.assignedTo !== undefined) {
    if (input.assignedTo === null) row.assigned_to = null;
    else {
      newAssignee = (await supportAgents(db)).find((a) => a.id === input.assignedTo);
      if (!newAssignee)
        throw new HttpError(422, 'VALIDATION_ERROR', 'Pick someone on the support team.', {
          fields: { assignedTo: 'Not a support agent' },
        });
      row.assigned_to = newAssignee._id;
    }
  }
  if (!Object.keys(row).length) return ticketDetail(db, req.user, reference);
  await db('support_tickets').where({ id: k.id }).update(row);
  const after = await loadTicket(db, reference);
  await audit(db, req, {
    action: 'tickets.update',
    entityType: 'support_ticket',
    entityId: k.reference,
    before: snapshot(k),
    after: snapshot(after),
  });
  if (row.status === 'resolved' && k.status !== 'resolved')
    notifyLater(
      db,
      k.user_id,
      {
        category: 'support',
        type: 'ticket_resolved',
        title: `${k.reference} resolved`,
        body: `We’ve marked “${k.subject}” as resolved. Reply if you still need help.`,
        link: `/app/support/${k.reference}`,
      },
      { email: true },
    );
  if (newAssignee && Number(newAssignee._id) !== Number(req.user.id))
    notifyLater(db, newAssignee._id, {
      category: 'support',
      type: 'ticket_assigned',
      title: `${k.reference} assigned to you`,
      body: k.subject,
      link: `/admin/support/${k.reference}`,
    });
  return ticketDetail(db, req.user, reference);
}

// ── Canned replies ──

const serializeCanned = (c) => ({
  id: c.id,
  title: c.title,
  body: c.body,
  updatedAt: c.updated_at,
});

export async function listCanned(db) {
  return (await db('canned_replies').orderBy('title')).map(serializeCanned);
}

async function getCanned(db, id) {
  const c = await db('canned_replies').where({ id }).first();
  if (!c) throw new HttpError(404, 'NOT_FOUND', 'Canned reply not found.');
  return serializeCanned(c);
}

export async function createCanned(db, req, { title, body }) {
  const [id] = await db('canned_replies').insert({ title, body, created_by: req.user.id });
  const after = await getCanned(db, id);
  await audit(db, req, {
    action: 'canned_reply.create',
    entityType: 'canned_reply',
    entityId: id,
    after,
  });
  return after;
}

export async function updateCanned(db, req, id, input) {
  const before = await getCanned(db, id);
  await db('canned_replies').where({ id }).update(input);
  const after = await getCanned(db, id);
  await audit(db, req, {
    action: 'canned_reply.update',
    entityType: 'canned_reply',
    entityId: id,
    before,
    after,
  });
  return after;
}

export async function deleteCanned(db, req, id) {
  const before = await getCanned(db, id);
  await db('canned_replies').where({ id }).del();
  await audit(db, req, {
    action: 'canned_reply.delete',
    entityType: 'canned_reply',
    entityId: id,
    before,
  });
}
